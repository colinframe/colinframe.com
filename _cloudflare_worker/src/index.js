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

// A tag line is a run of hashtags alone on a line, e.g. `#work #attention`,
// typed at the top of the draft. The lookahead is what keeps it from eating a
// sentence that merely opens with a hashtag: the run has to be the whole line.
//
// This cannot be confused with the H1 below, which needs whitespace after its
// `#`, where a hashtag needs a word character. `# Heading` is a heading and
// `#heading` is a tag, and no draft can be read as both.
const TAG_LINE = /^\s*((?:#[A-Za-z0-9][\w-]*[ \t,]*)+)(?=\n|$)/

const readTags = run => [
	...new Set([ ...run.matchAll(/#([\w-]+)/g) ].map(m => m[1].toLowerCase()))
]

// Precedence: a `tags:` the library already wrote from micropub `category`
// wins, then hashtags typed in the draft, then the fallback. Order is kept as
// typed, because the first tag is the primary one.
const tagsFieldFor = (frontMatter, tags = []) => {
	if (/^tags:/m.test(frontMatter)) return ''
	return `tags: [${tags.length ? tags.join(', ') : FALLBACK_TAG}]\n`
}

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

	// The top of the body can carry three things the front matter wants
	// instead: a cover image, a tag line, and an H1 repeating the title. Loop
	// over them rather than matching in sequence, because each pattern only
	// fires at the very start of the body - matched in a fixed order, a draft
	// that puts its tags under the heading would keep neither.
	let coverField = ''
	let tags = []
	let h1Seen = false

	for (let consumed = true; consumed; ) {
		consumed = false

		if (!coverField) {
			const img = postBody.match(/^\s*!\[[^\]]*\]\(([^)]+)\)/)
			if (img) {
				coverField = `cover: ${img[1]}\n`
				postBody = postBody.replace(img[0], '')
				consumed = true
			}
		}

		if (!tags.length) {
			const tagLine = postBody.match(TAG_LINE)
			if (tagLine) {
				tags = readTags(tagLine[1])
				postBody = postBody.replace(tagLine[0], '')
				consumed = true
			}
		}

		if (!h1Seen) {
			// The title is in the front matter already.
			const h1 = postBody.match(/^\s*#\s+[^\n]+\n*/)
			if (h1) {
				h1Seen = true
				postBody = postBody.replace(h1[0], '')
				consumed = true
			}
		}
	}

	// Leave exactly one blank line between the front matter and the body.
	postBody = postBody.replace(/^\s+/, '\n\n')

	return frontMatter.replace(
		/^---\n/,
		`---\n${CUSTOM_FRONT_MATTER}${coverField}${tagsFieldFor(frontMatter, tags)}`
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