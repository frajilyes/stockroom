import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { StockChange } from './api.ts';

export interface LiveState {
  connected: boolean;
  socketId: string | null;
  received: number;
  last: StockChange | null;
  error: string | null;
}

export function useStockFeed(token: string | null, onChange: (change: StockChange) => void) {
  const [state, setState] = useState<LiveState>({
    connected: false,
    socketId: null,
    received: 0,
    last: null,
    error: null,
  });

  const handler = useRef(onChange);

  useEffect(() => {
    handler.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!token) return;

    const socket: Socket = io({ path: '/realtime', auth: { token }, transports: ['websocket'] });

    socket.on('realtime:hello', (hello: { socketId: string }) => {
      setState((s) => ({ ...s, connected: true, socketId: hello.socketId, error: null }));
    });

    socket.on('stock:changed', (change: StockChange) => {
      setState((s) => ({ ...s, received: s.received + 1, last: change }));
      handler.current(change);
    });

    socket.on('disconnect', () => {
      setState((s) => ({ ...s, connected: false, socketId: null }));
    });

    socket.on('connect_error', (error: Error) => {
      setState((s) => ({ ...s, connected: false, error: error.message }));
    });

    return () => {
      socket.close();
    };
  }, [token]);

  return state;
}
