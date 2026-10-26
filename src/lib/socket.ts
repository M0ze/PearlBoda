import { io, type Socket } from 'socket.io-client';
import { API_BASE } from './api';

export interface SocketAuth {
  token?: string;
  rideToken?: string;
}

/**
 * The API authorises the handshake: an account token, or the single ride's
 * tracking token for guests. The server decides which rooms we may join.
 */
export function createRideSocket(auth: SocketAuth): Socket {
  return io(API_BASE || window.location.origin, {
    auth,
    transports: ['websocket', 'polling'],
    reconnectionDelayMax: 5000,
    timeout: 8000,
  });
}
