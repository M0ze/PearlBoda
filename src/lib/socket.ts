import { io, type Socket } from 'socket.io-client';
import { API_BASE } from './api';

export interface SocketAuth {
  token?: string;
  rideToken?: string;
}

/**
 * The API authorises the handshake: an account token, or the single ride's
 * tracking token for guests. The server decides which rooms we may join.
 *
 * On Vercel the function is mounted under /api and connections must use the
 * WebSocket transport directly (Socket.IO's default long-polling cannot be
 * pinned to a Fluid instance). Locally Vite proxies /socket.io to :3000.
 */
export function createRideSocket(auth: SocketAuth): Socket {
  const production = import.meta.env.PROD;
  return io(API_BASE || window.location.origin, {
    auth,
    path: production ? '/api/socket.io' : '/socket.io',
    transports: production ? ['websocket'] : ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelayMax: 5000,
    timeout: 8000,
  });
}
