// https://moth.ryozan.app on this machine only, in front of the local API: the app talks to
// studios over https and nothing else, so the test does too. Usage: node https-proxy.mjs cert key
import { readFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'

const [cert, key] = process.argv.slice(2).map((file) => readFileSync(file))
https.createServer({ cert, key }, (request, response) => {
  // A slow answer is worth a line: it tells a slow studio from a slow test machine.
  const arrived = Date.now()
  response.on('close', () => {
    const took = Date.now() - arrived
    if (took > 2000 || !response.writableFinished) {
      console.log(`${new Date(arrived).toISOString()} ${request.method} ${request.url} ${took} ms ${response.writableFinished ? 'answered' : 'given up'}`)
    }
  })
  const upstream = http.request(
    // A fresh connection each time: the API drops idle ones, and a reused one then fails as a 502.
    { agent: false, host: '127.0.0.1', port: 18810, method: request.method, path: request.url, headers: request.headers },
    (answer) => { response.writeHead(answer.statusCode, answer.headers); answer.pipe(response) },
  )
  upstream.on('error', () => response.writeHead(502).end())
  request.pipe(upstream)
}).listen(443, '127.0.0.1')
