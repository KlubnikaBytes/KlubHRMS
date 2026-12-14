import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function isPortListening(port = 5000, host = '127.0.0.1', timeoutMs = 400) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(port, host);
  });
}

function autoStartBackendPlugin() {
  let backendChild = null;
  const stopChild = () => {
    if (backendChild && !backendChild.killed) {
      try {
        backendChild.kill();
      } catch {
        // ignore cleanup error
      }
      backendChild = null;
    }
  };

  return {
    name: 'klubhrms-auto-backend',
    async configureServer(server) {
      const alreadyUp = await isPortListening(5000, '127.0.0.1');
      if (alreadyUp) {
        console.log('[KlubHRMS] Backend detected on http://127.0.0.1:5000');
        return;
      }

      const backendDir = path.resolve(__dirname, '../backend');
      console.log('[KlubHRMS] Port 5000 is idle — starting backend server automatically...');
      backendChild = spawn(process.execPath, ['src/server.js'], {
        cwd: backendDir,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });

      backendChild.stdout?.on('data', (chunk) => {
        const text = chunk.toString().trim();
        if (text && text.includes('Backend started')) {
          console.log('[KlubHRMS] Backend ready on http://127.0.0.1:5000');
        }
      });
      backendChild.stderr?.on('data', (chunk) => {
        const text = chunk.toString().trim();
        if (text) console.error('[KlubHRMS backend]', text);
      });
      backendChild.on('exit', (code) => {
        if (code && code !== 0) {
          console.error(`[KlubHRMS] Backend exited with code ${code}`);
        }
        backendChild = null;
      });

      server.httpServer?.once('close', stopChild);
      process.once('exit', stopChild);
      process.once('SIGINT', stopChild);
      process.once('SIGTERM', stopChild);
    },
  };
}

function attachSafeProxyHandlers(proxy) {
  proxy.on('error', (err, _req, res) => {
    const code = err?.code;
    if (code === 'ECONNABORTED' || code === 'ECONNRESET' || code === 'EPIPE') {
      return;
    }
    if (code === 'ECONNREFUSED') {
      if (res && typeof res.writeHead === 'function' && !res.headersSent) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            success: false,
            error: {
              code: 'BACKEND_STARTING',
              message: 'Backend server is starting up on port 5000, retrying automatically...',
            },
          })
        );
      }
      return;
    }
    console.error('[vite proxy error]', err?.message || err);
  });
  proxy.on('proxyReqWs', (_proxyReq, _req, socket) => {
    socket.on('error', (err) => {
      if (
        err?.code === 'ECONNABORTED' ||
        err?.code === 'ECONNRESET' ||
        err?.code === 'EPIPE' ||
        err?.code === 'ECONNREFUSED'
      ) {
        return;
      }
      console.error('[vite ws socket error]', err?.message || err);
    });
  });
}

export default defineConfig({
  plugins: [react(), tailwindcss(), autoStartBackendPlugin()],
  server: {
    port: 5173,
    strictPort: true,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
        configure: attachSafeProxyHandlers,
      },
      '/socket.io': {
        target: 'http://127.0.0.1:5000',
        ws: true,
        changeOrigin: true,
        configure: attachSafeProxyHandlers,
      },
    },
  },
});
