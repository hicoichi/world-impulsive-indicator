import { describe, expect, test } from 'vitest'
import { hashOfScreen, pageUrl, screenOfHash } from '../../../app/domain/screen'

describe('画面とハッシュ', () => {
  test.each([
    ['', { name: 'top' }],
    ['#/earth', { name: 'earth' }],
    ['#', { name: 'top' }],
    ['#/p/abcdefgh', { name: 'page', id: 'abcdefgh' }],
    ['#/p/abcdefgh/', { name: 'page', id: 'abcdefgh' }],
    ['#/p/', { name: 'top' }],
    ['#/x/abcdefgh', { name: 'top' }],
  ])('%j', (hash, expected) => {
    expect(screenOfHash(hash)).toEqual(expected)
  })

  test('地球と街ページは URL に残る（作成画面は残さない）', () => {
    expect(hashOfScreen({ name: 'earth' })).toBe('#/earth')
    expect(hashOfScreen({ name: 'page', id: 'abcdefgh' })).toBe('#/p/abcdefgh')
    expect(hashOfScreen({ name: 'create' })).toBe('')
    expect(hashOfScreen({ name: 'top' })).toBe('')
  })

  test('共有する URL', () => {
    expect(pageUrl('https://hicoichi.github.io/world-impulsive-indicator/', 'abcdefgh')).toBe('https://hicoichi.github.io/world-impulsive-indicator/#/p/abcdefgh')
    expect(pageUrl('https://example.test/#/p/old', 'abcdefgh')).toBe('https://example.test/#/p/abcdefgh')
  })
})
