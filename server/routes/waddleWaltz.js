import websocket from '@fastify/websocket';
import { createArenaManager } from '../waddleWaltz/arena.js';

// Waddle Waltz's arena (github.com/Sclondon/IcePond): one socket per player for as long as
// they're skating the shared pond. See waddleWaltz/arena.js for what the room keeps and what
// the games tell each other. Guests can play.

const HEARTBEAT_MS = 30_000;

export default async function waddleWaltzRoutes(fastify, { arena: injectedArena } = {}) {
    const log = fastify.log.child({ feature: 'waddle-waltz' });
    const arena = injectedArena ?? createArenaManager({ log });
    if (!fastify.hasDecorator('websocketServer')) {
        await fastify.register(websocket, { options: { maxPayload: 8192 } });
    }
    const sockets = new Set();
    const heartbeat = setInterval(() => {
        for (const socket of sockets) {
            if (socket.isAlive === false) {
                socket.terminate();
                continue;
            }
            socket.isAlive = false;
            socket.ping();
        }
    }, HEARTBEAT_MS);
    heartbeat.unref();
    fastify.addHook('onClose', async () => {
        clearInterval(heartbeat);
        arena.close();
    });

    fastify.get('/ws', { websocket: true }, (socket) => {
        sockets.add(socket);
        socket.isAlive = true;
        socket.on('pong', () => {
            socket.isAlive = true;
        });
        socket.on('error', (error) => log.warn({ err: error }, 'Waddle Waltz socket error'));
        socket.on('close', () => {
            sockets.delete(socket);
            arena.disconnect(socket);
        });
        socket.on('message', (raw, isBinary) => {
            try {
                if (isBinary) {
                    arena.relay(socket, raw);
                    return;
                }
                if (raw.length > 400) return;
                arena.message(socket, JSON.parse(raw.toString()));
            } catch (error) {
                if (!(error instanceof SyntaxError)) log.error({ err: error }, 'Waddle Waltz message failed');
            }
        });
    });
}
