import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createHash } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from '../src/App'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** Answers each request with the given chunks, which may split lines anywhere. */
function stubApi(chunks: string[], status = 200, contentType = 'application/x-ndjson') {
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => {
    const body = new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk))
        controller.close()
      },
    })
    return new Response(body, { status, headers: { 'content-type': contentType } })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

async function ask(question: string) {
  await userEvent.type(screen.getByLabelText('Your question'), `${question}{Enter}`)
}

it('shows an answer, even when lines arrive in pieces', async () => {
  stubApi(['{"type":"text","te', 'xt":"At **Net"}\n{"type":"text","text":"tex**."}\n', '{"type":"done","truncated":false}\n'])
  render(<App />)
  await ask('Where do you work?')
  expect(await screen.findByText('Nettex')).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Where do you work?' })).toBeInTheDocument()
})

it('sends the hash CloudFront needs, and the earlier messages', async () => {
  const fetchMock = stubApi(['{"type":"text","text":"Yes."}\n{"type":"done","truncated":false}\n'])
  render(<App />)
  await ask('One?')
  await screen.findByText('Yes.')
  await ask('Two?')
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))

  const init = fetchMock.mock.calls[1]![1]
  const headers = init.headers as Record<string, string>
  expect(headers['x-amz-content-sha256']).toBe(createHash('sha256').update(init.body as string).digest('hex'))
  expect(JSON.parse(init.body as string).messages).toEqual([
    { role: 'user', content: 'One?' },
    { role: 'assistant', content: 'Yes.' },
    { role: 'user', content: 'Two?' },
  ])
})

it.each([
  ['the monthly budget', ['{"type":"error","code":"budget"}\n'], 429, undefined, /used its budget for the month/],
  ['the hourly limit', ['{"type":"error","code":"ip_hour"}\n'], 429, undefined, /limit of questions for this hour/],
  ['a firewall block', ['<html>Forbidden</html>'], 403, 'text/html', /wait five minutes/],
  ['an outage', ['<html>Bad gateway</html>'], 502, 'text/html', /isn’t available right now/],
  ['a dropped connection', ['{"type":"text","text":"Half"}\n'], 200, undefined, /was interrupted/],
] as const)('explains %s', async (_name, chunks, status, contentType, message) => {
  stubApi([...chunks], status, contentType)
  render(<App />)
  await ask('Hello?')
  expect(await screen.findByText(message)).toBeInTheDocument()
})

it('says when an answer was cut short', async () => {
  stubApi(['{"type":"text","text":"Long"}\n{"type":"done","truncated":true}\n'])
  render(<App />)
  await ask('Everything?')
  expect(await screen.findByText(/cut short/)).toBeInTheDocument()
})

it('opens links in a new tab and never loads images from an answer', async () => {
  stubApi(['{"type":"text","text":"[Site](https://example.com) ![x](https://evil.example/a.png)"}\n{"type":"done","truncated":false}\n'])
  render(<App />)
  await ask('Links?')
  expect(await screen.findByRole('link', { name: 'Site' })).toHaveAttribute('target', '_blank')
  expect(document.querySelector('img[src*="evil"]')).toBeNull()
})
