// Vercel Function entrypoint. Vercel rewrites /api/* here, then this Node
// server handles both REST and the Socket.IO upgrade on one connection.
// Set env: DATABASE_URL, JWT_SECRET, CORS_ORIGIN, SOCKET_PATH=/api/socket.io.
process.env.SOCKET_PATH ||= '/api/socket.io'

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required on Vercel (SQLite cannot use a serverless filesystem)')
}

import apiModule from '../server/server.js'

const { prepare, server } = apiModule
await prepare()

export default server
