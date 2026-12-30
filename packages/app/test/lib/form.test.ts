import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ClipboardEvent } from 'react'
import { pasteToken, POSTGRES_URL } from '../../src/lib/form.ts'

const paste = (text: string, pattern = String.raw`\d{6,}:[\w\-]{30,}`) => {
  const input = Object.assign(new EventTarget(), { value: 'before' })
  let stopped = false
  pasteToken({ pattern })({ clipboardData: { getData: () => text }, currentTarget: input, preventDefault: () => { stopped = true } } as unknown as ClipboardEvent<HTMLInputElement>)
  return { value: input.value, stopped }
}

test('a pasted message leaves only its token, and anything else pastes as it is', () => {
  const token = '123456789:AAEabcdefghijklmnopqrstuvwxyz_-12'
  assert.deepEqual(paste(`Done! Use this token to access the HTTP API:\n${token}\nKeep your token secure.`), { value: token, stopped: true })
  assert.deepEqual(paste(`${token} `), { value: token, stopped: true })
  assert.deepEqual(paste('not a token'), { value: 'before', stopped: false })
})

test('a database address keeps its whole password and loses the command around it', () => {
  const url = 'postgresql://u:it\'s#1@db.example.com/x?sslmode=require'
  assert.equal(paste(`psql '${url}'`, POSTGRES_URL).value, url)
  assert.equal(paste(` ${url}\n`, POSTGRES_URL).value, url)
})
