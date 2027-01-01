import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transformPost } from '../src/index.js'

const post = (frontMatter, body = 'Body text.') =>
	`---\n${frontMatter}\n---\n${body}\n`

const fm = out => out.split('\n---\n')[0]

test('adds the fallback tag when the client sent no category', () => {
	const out = transformPost(post('title: A Post'))
	assert.match(fm(out), /^tags: \[uncategorised\]$/m)
})

test('leaves a tag list from `category` alone', () => {
	const out = transformPost(post('title: A Post\ntags:\n  - cycling\n  - attention'))
	assert.doesNotMatch(out, /uncategorised/)
	assert.match(fm(out), /^tags:$/m)
	assert.match(fm(out), /^ {2}- cycling$/m)
})

test('leaves a single scalar tag alone', () => {
	const out = transformPost(post('title: A Post\ntags: books'))
	assert.doesNotMatch(out, /uncategorised/)
	assert.match(fm(out), /^tags: books$/m)
})

test('a `tags:` line in the body does not count as a tag', () => {
	const out = transformPost(post('title: A Post', 'I wrote\ntags: in yaml\nonce.'))
	assert.match(fm(out), /^tags: \[uncategorised\]$/m)
})

test('injects the theme front matter', () => {
	const out = transformPost(post('title: A Post'))
	for (const line of ['navigation: true', 'class: post-template', 'layout: post', 'current: post'])
		assert.match(fm(out), new RegExp(`^${line}$`, 'm'))
})

test('lifts a leading image into cover and removes it from the body', () => {
	const out = transformPost(post('title: Photo', '![a bike](https://e/bike.jpg)\n\nAfter.'))
	assert.match(fm(out), /^cover: https:\/\/e\/bike\.jpg$/m)
	assert.doesNotMatch(out.split('\n---\n')[1], /!\[/)
})

test('leaves an image that does not open the post', () => {
	const out = transformPost(post('title: Photo', 'Intro.\n\n![a bike](https://e/bike.jpg)'))
	assert.doesNotMatch(fm(out), /^cover:/m)
	assert.match(out.split('\n---\n')[1], /!\[a bike\]/)
})

test('drops a leading H1, since the title is in the front matter', () => {
	// The H1 pattern consumes the blank line after it, so unlike the plain
	// case the body is not re-padded. Harmless to Jekyll, but pinned here so
	// the difference is a decision rather than a surprise.
	const out = transformPost(post('title: Heading Post', '# Heading Post\n\nThe body.'))
	assert.equal(out.split('\n---\n')[1], 'The body.\n')
})

test('pads the body when there is no H1 to strip', () => {
	const out = transformPost(post('title: A Post', 'The body.'))
	assert.equal(out.split('\n---\n')[1], '\n\nThe body.\n')
})

test('returns null for content it has already rewritten', () => {
	const once = transformPost(post('title: A Post'))
	assert.equal(transformPost(once), null)
})

test('returns null for content with no front matter', () => {
	assert.equal(transformPost('Just a body, no front matter.\n'), null)
})

// --- the hashtag line -------------------------------------------------
// Tags are typed at the top of the draft in iA Writer, which sends no
// micropub categories of its own. The first one is the primary tag, so order
// has to survive the trip.

const body = out => out.split('\n---\n')[1]

test('lifts a hashtag line into tags, keeping the order typed', () => {
	const out = transformPost(post('title: A Post', '#work #attention\n\nThe body.'))
	assert.match(fm(out), /^tags: \[work, attention\]$/m)
})

test('removes the hashtag line from the body', () => {
	const out = transformPost(post('title: A Post', '#work #attention\n\nThe body.'))
	assert.doesNotMatch(body(out), /#work/)
	assert.match(body(out), /The body\./)
})

test('takes the cover whether the tags come above or below the image', () => {
	const above = transformPost(post('title: P', '#film #books\n\n![](https://e/a.jpg)\n\nText.'))
	const below = transformPost(post('title: P', '![](https://e/a.jpg)\n\n#film #books\n\nText.'))
	for (const out of [above, below]) {
		assert.match(fm(out), /^cover: https:\/\/e\/a\.jpg$/m)
		assert.match(fm(out), /^tags: \[film, books\]$/m)
		assert.doesNotMatch(body(out), /!\[|#film/)
	}
})

test('a category from the client still wins over a hashtag line', () => {
	const out = transformPost(post('title: P\ntags: books', '#work #attention\n\nThe body.'))
	assert.match(fm(out), /^tags: books$/m)
	assert.doesNotMatch(fm(out), /work/)
	// The line is consumed either way. It was typed as metadata, not prose,
	// so leaving it would publish `#work #attention` as the opening line.
	assert.doesNotMatch(body(out), /#work/)
})

test('downcases and de-duplicates', () => {
	const out = transformPost(post('title: P', '#Work #WORK #Attention\n\nThe body.'))
	assert.match(fm(out), /^tags: \[work, attention\]$/m)
})

test('accepts commas between tags', () => {
	const out = transformPost(post('title: P', '#work, #attention\n\nThe body.'))
	assert.match(fm(out), /^tags: \[work, attention\]$/m)
})

test('a sentence that merely opens with a hashtag is not a tag line', () => {
	const out = transformPost(post('title: P', '#work is a tag I use a lot.\n\nMore.'))
	assert.match(fm(out), /^tags: \[uncategorised\]$/m)
	assert.match(body(out), /#work is a tag/)
})

test('an H1 is a heading and a hashtag is a tag', () => {
	// `# Heading` needs the space, `#heading` needs a word character. No draft
	// can be read as both, which is what lets them sit in the same few lines.
	const out = transformPost(post('title: Heading', '# Heading\n\n#books\n\nThe body.'))
	assert.match(fm(out), /^tags: \[books\]$/m)
	assert.doesNotMatch(body(out), /Heading|#books/)
})

test('still falls back when the draft carries no tags at all', () => {
	const out = transformPost(post('title: P', '![](https://e/a.jpg)\n\nThe body.'))
	assert.match(fm(out), /^tags: \[uncategorised\]$/m)
	assert.match(fm(out), /^cover: https:\/\/e\/a\.jpg$/m)
})
