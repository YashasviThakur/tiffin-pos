// Serve the two editable pages directly. Never serve the repository or POS data.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const port = Number(process.env.STAFF_PORT || 4793);
const routes = new Map([['/', 'preview.html'], ['/preview.html', 'preview.html'], ['/index.html', 'index.html']]);
createServer(async (req, res) => {
  const file = routes.get(req.url.split('?')[0]);
  if (!file || !['GET', 'HEAD'].includes(req.method)) return res.writeHead(404).end();
  try {
    const html = await readFile(new URL(file, import.meta.url));
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
      'X-Frame-Options': 'SAMEORIGIN', 'X-Content-Type-Options': 'nosniff' });
    res.end(html);
  } catch {
    res.writeHead(503).end('Could not load the preview. Refresh after saving the page.');
  }
}).listen(port, '0.0.0.0', () => console.log('Staff 09 on http://localhost:' + port + '/'));
