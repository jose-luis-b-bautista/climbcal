import { describe, expect, it } from 'vitest'
import { hasProfanity, isDuplicateComment, PROFANITY_WORDS } from './moderation'

describe('hasProfanity', () => {
  it('detects exact banned words', () => {
    expect(hasProfanity('fuck')).toBe(true)
    expect(hasProfanity('shit')).toBe(true)
    expect(hasProfanity('bitch')).toBe(true)
  })

  it('is case-insensitive', () => {
    expect(hasProfanity('FUCK')).toBe(true)
    expect(hasProfanity('ShIt')).toBe(true)
  })

  it('handles leetspeak substitutions', () => {
    expect(hasProfanity('fvck')).toBe(true) // v ≈ u in leet
    expect(hasProfanity('sh1t')).toBe(true)
    expect(hasProfanity('b1tch')).toBe(true)
    expect(hasProfanity('c0ck')).toBe(true)
    expect(hasProfanity('p1ss')).toBe(true)
  })

  it('strips diacritics', () => {
    expect(hasProfanity('fück')).toBe(true)
    expect(hasProfanity('shït')).toBe(true)
  })

  it('removes zero-width joiners', () => {
    expect(hasProfanity('f\u200duc\u200dk')).toBe(true)
    expect(hasProfanity('sh\u200dit')).toBe(true)
  })

  it('respects word boundaries - no false positive on "class"', () => {
    expect(hasProfanity('class')).toBe(false)
    expect(hasProfanity('pass')).toBe(false)
    expect(hasProfanity('assassin')).toBe(false)
    expect(hasProfanity('grass')).toBe(false)
    expect(hasProfanity('assess')).toBe(false)
  })

  it('respects word boundaries - no false positive on "hell" in "hello"', () => {
    expect(hasProfanity('hello')).toBe(false)
    expect(hasProfanity('hellish')).toBe(false)
    expect(hasProfanity('shell')).toBe(false)
  })

  it('detects profanity as whole words with punctuation', () => {
    expect(hasProfanity('This is fuck great')).toBe(true)
    expect(hasProfanity('What the hell?')).toBe(true)
    expect(hasProfanity('Don\'t be a dick.')).toBe(true)
  })

  it('returns false for clean text', () => {
    expect(hasProfanity('Great session today!')).toBe(false)
    expect(hasProfanity('Thanks for the beta.')).toBe(false)
    expect(hasProfanity('')).toBe(false)
    expect(hasProfanity('   ')).toBe(false)
  })
})

describe('isDuplicateComment', () => {
  it('detects exact duplicate', () => {
    expect(isDuplicateComment(['Great climb!'], 'Great climb!')).toBe(true)
  })

  it('ignores whitespace differences', () => {
    expect(isDuplicateComment(['Great climb!'], '  Great climb!  ')).toBe(true)
  })

  it('returns false for different text', () => {
    expect(isDuplicateComment(['Great climb!'], 'Great climb')).toBe(false)
    expect(isDuplicateComment(['Great climb!'], 'Great climb!!')).toBe(false)
  })

  it('handles empty previous list', () => {
    expect(isDuplicateComment([], 'anything')).toBe(false)
  })
})

describe('PROFANITY_WORDS export', () => {
  it('is non-empty and contains expected entries', () => {
    expect(PROFANITY_WORDS.length).toBeGreaterThan(0)
    expect(PROFANITY_WORDS).toContain('fuck')
    expect(PROFANITY_WORDS).toContain('shit')
  })
})