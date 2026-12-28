import assert from 'node:assert/strict'
import test from 'node:test'
import { parseOpenedLink, parseStudioAddress, studioHost } from './studio-address.ts'

test('a shop code becomes its ryozan.app address', () => {
  assert.equal(parseStudioAddress(' Moth '), 'https://moth.ryozan.app')
  assert.equal(parseStudioAddress('river-city'), 'https://river-city.ryozan.app')
})

test('a full address keeps only its host', () => {
  assert.equal(parseStudioAddress('studio.example.com/portal?x=1'), 'https://studio.example.com')
  assert.equal(parseStudioAddress('https://Studio.Example.com/'), 'https://studio.example.com')
})

test('anything that is not a public https host is refused', () => {
  for (const bad of ['', '   ', 'http://studio.example.com', 'javascript://alert(1)', 'https://user:pw@studio.example.com',
    'https://studio.example.com:8080', '10.0.0.4', 'https://127.0.0.1', 'www', 'admin', '-moth', 'two words', 'https://localhost']) {
    assert.equal(parseStudioAddress(bad), null, bad)
  }
})

test('an opened link keeps its path, query and fragment', () => {
  assert.deepEqual(parseOpenedLink('https://moth.ryozan.app/join?token=Abc.Def#top'),
    { origin: 'https://moth.ryozan.app', path: '/join?token=Abc.Def#top' })
  assert.deepEqual(parseOpenedLink('https://moth.ryozan.app//evil.example'), { origin: 'https://moth.ryozan.app', path: '/' })
  assert.equal(parseOpenedLink('ryozan://moth'), null)
  assert.equal(studioHost('https://moth.ryozan.app'), 'moth.ryozan.app')
})
