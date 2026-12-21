import Micropub from '@benjifs/micropub'
import GitHubStore from '@benjifs/github-store'

// Custom front matter fields to inject
const CUSTOM_FRONT_MATTER = `navigation: true
class: post-template
layout: post
current: post
`

// UTF-8 safe base64 encoding/decoding
function base64Decode(str) {
	const bytes = Uint8Array.from(atob(str), c => c.charCodeAt(0))
	return new TextDecoder().decode(bytes)
}

function base64Encode(str) {
	const bytes = new TextEncoder().encode(str)
	return btoa(String.fromCharCode(...bytes))
}

// Micropub's `category` property is already mapped to `tags:` by
// @benjifs/micropub, whose translateProps option defaults to on, so a client
// that sends categories needs nothing from us. iA Writer sends none.
//
// The theme leans on tags: the first one is the post's primary tag, which
// labels its card, places it on /tag/<name>/ and makes it eligible to appear
// in another post's Read Next footer. A post carrying none of that still
// builds and still looks almost right, which is how one nearly went out
// untagged. Mark those instead, so the gap is a visible line in the draft
// rather than an absence nobody notices.
const FALLBACK_TAG = 'uncategorised'

const tagsFieldFor = frontMatter =>
	/^tags:/m.test(frontMatter) ? '' : `tags: [${FALLBACK_TAG}]\n`

// Rewrites the markdown the library generated, on its way to GitHub: injects
// the theme's fixed front matter, lifts a leading image into `cover:`, drops a
// duplicated H1, and guarantees a `tags:` line. Returns null when there is
// nothing to do, so the caller leaves the request body untouched.
export function transformPost(decoded) {
	// Not ours to rewrite, or already rewritten.
	if (!decoded.startsWith('---') || decoded.includes('navigation: true')) return null

	const endOfFrontMatter = decoded.indexOf('\n---', 3)

	if (endOfFrontMatter === -1) {
		// No closing ---, so there is no body to separate out.
		return decoded.replace(/^---\n/, `---\n${CUSTOM_FRONT_MATTER}${tagsFieldFor(decoded)}`)
	}

	const frontMatter = decoded.substring(0, endOfFrontMatter)
	let postBody = decoded.substring(endOfFrontMatter + 4) // +4 to skip \n---

	// Lift the first image into `cover:`, but only where it opens the post.
	const imgMatch = postBody.match(/^\s*!\[[^\]]*\]\(([^)]+)\)/)
	let coverField = ''
	if (imgMatch) {
		coverField = `cover: ${imgMatch[1]}\n`
		postBody = postBody.replace(imgMatch[0], '')
	}

	// Drop a leading H1: the title is in the front matter already.
	postBody = postBody.replace(/^\s*#\s+[^\n]+\n*/, '')

	// Leave exactly one blank line between the front matter and the body.
	postBody = postBody.replace(/^\s+/, '\n\n')

	return frontMatter.replace(
		/^---\n/,
		`---\n${CUSTOM_FRONT_MATTER}${coverField}${tagsFieldFor(frontMatter)}`
	) + '\n---\n' + postBody
}

// Initialize micropub instance with environment variables
function getMicropub(env) {
	const store = new GitHubStore({
		token: env.GITHUB_TOKEN,
		user: env.GITHUB_USER,
		repo: env.GITHUB_REPO,
	})

	// Fix GitHub API compatibility for Cloudflare Workers
	// AND inject custom front matter into markdown files
	const originalFetch = globalThis.fetch
	globalThis.fetch = async function(url, options = {}) {
		if (url && url.includes('api.github.com')) {
			// Decode URL-encoded slashes
			let fixedUrl = url.replace(/%2F/g, '/')
			
			// Add required User-Agent header
			const headers = options.headers || {}
			if (!headers['User-Agent'] && !headers['user-agent']) {
				headers['User-Agent'] = 'Micropub-Cloudflare-Worker/1.0'
			}
			
			// Rewrite the post on its way through
			if ((options.method === 'PUT' || options.method === 'POST') && options.body) {
				try {
					const requestBody = JSON.parse(options.body)
					if (requestBody.content) {
						const modified = transformPost(base64Decode(requestBody.content))
						if (modified !== null) {
							requestBody.content = base64Encode(modified)
							options.body = JSON.stringify(requestBody)
						}
					}
				} catch (e) {
					// If parsing fails, continue with original body
					console.error('Failed to inject front matter:', e)
				}
			}
			
			return originalFetch(fixedUrl, { ...options, headers })
		}
		
		return originalFetch(url, options)
	}

	return new Micropub({
		store,
		me: env.ME,
		tokenEndpoint: env.TOKEN_ENDPOINT,
		contentDir: '_drafts', // see README: the deployed worker has written here since 2025-12-11
		mediaDir: 'images/posts',
		config: {},
		formatSlug: (type, filename) => {
			// Add date prefix if not already present (Jekyll requirement: YYYY-MM-DD-title.md)
			if (!/^\d{4}-\d{2}-\d{2}-.+/.test(filename)) {
				const today = new Date()
				const datePrefix = today.toISOString().split('T')[0] + '-'
				return datePrefix + filename
			}
			return filename
		}
	})
}

export default {
	async fetch(request, env, ctx) {
		const url = new URL(request.url)
		const micropub = getMicropub(env)

		try {
			// Route based on pathname
			if (url.pathname === '/media' || url.pathname === '/media/') {
				return await micropub.mediaHandler(request)
			} else if (url.pathname === '/micropub' || url.pathname === '/micropub/') {
				const q = url.searchParams.get('q')
				
				// Handle unauthenticated config queries
				if (q === 'config') {
					return new Response(
						JSON.stringify({
							'media-endpoint': 'https://micropub.colin-c77.workers.dev/media',
						}),
						{
							status: 200,
							headers: { 
								'Content-Type': 'application/json',
								'Access-Control-Allow-Origin': '*'
							}
						}
					)
				}
				
				return await micropub.micropubHandler(request)
			}

			// Handle root path or 404
			return new Response('Not Found', { status: 404 })
		} catch (error) {
			console.error('Error:', error)
			return new Response(
				JSON.stringify({ 
					error: 'internal_server_error',
					error_description: error.message 
				}),
				{
					status: 500,
					headers: { 'Content-Type': 'application/json' }
				}
			)
		}
	}
}