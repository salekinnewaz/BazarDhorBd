import cors from 'cors';
import express from 'express';
import {
  addReport,
  AddReportInput,
  getProduct,
  getProducts,
  getReports,
  getSnapshot,
  initStore,
  publishPublicSnapshot,
} from './db';
import { loadUrlMap, runSync } from './sync';

const PORT = Number(process.env.PORT ?? 3001);

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

/**
 * In-memory lock so two concurrent sync requests cannot scrape the same
 * storefronts at the same time (which would double the load and could
 * interleave partial writes).
 */
let syncInFlight: Promise<unknown> | null = null;

app.get('/api/health', (_req, res) => {
  const snapshot = getSnapshot();
  const urlMap = loadUrlMap();
  res.json({
    status: 'ok',
    lastSyncAt: snapshot.lastSyncAt,
    mappedProductCount: Object.keys(urlMap).length,
    productCount: snapshot.products.length,
    reportCount: snapshot.reports.length,
    syncInProgress: syncInFlight !== null,
  });
});

app.get('/api/prices', (_req, res) => {
  const snapshot = getSnapshot();
  res.json({
    lastSyncAt: snapshot.lastSyncAt,
    products: snapshot.products,
    reports: snapshot.reports,
    syncMeta: snapshot.syncMeta,
  });
});

app.post('/api/reports', (req, res) => {
  try {
    const body = req.body ?? {};
    const input: AddReportInput = {
      productId: String(body.productId ?? ''),
      areaId: String(body.areaId ?? ''),
      bazarNameEn: String(body.bazarNameEn ?? ''),
      bazarNameBn: String(body.bazarNameBn ?? ''),
      price: Number(body.price),
      unitLabelBn: String(body.unitLabelBn ?? 'কেজি'),
      unitLabelEn: String(body.unitLabelEn ?? 'kg'),
      note: body.note ? String(body.note) : undefined,
      reporterName: String(body.reporterName ?? ''),
    };

    if (!input.productId) {
      res.status(400).json({ error: 'productId is required.' });
      return;
    }

    const result = addReport(input);
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/sync', async (_req, res) => {
  if (syncInFlight) {
    res.status(409).json({
      error: 'A sync is already running. Please wait for it to finish.',
    });
    return;
  }

  // Set the lock before awaiting so a second request arriving during the
  // scrape is rejected rather than overlapping.
  const task = runSync({});
  syncInFlight = task;

  try {
    const summary = await task;
    res.json(summary);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  } finally {
    syncInFlight = null;
  }
});

app.post('/api/sync/:productId', async (req, res) => {
  const productId = req.params.productId;
  const product = getProduct(productId);
  if (!product) {
    res.status(404).json({ error: `Unknown product: ${productId}` });
    return;
  }

  // A single-product sync is allowed to run alongside a full sync; it simply
  // works on its own product and writes through the same atomic persist path.
  try {
    const summary = await runSync({ productId });
    const updated = getProduct(productId);
    res.json({
      summary,
      product: updated,
      syncMeta: getSnapshot().syncMeta[productId] ?? null,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.get('/api/reports', (_req, res) => {
  res.json({ reports: getReports() });
});

app.get('/api/products', (_req, res) => {
  res.json({ products: getProducts() });
});

// Boot: ensure the store exists before serving anything.
await initStore();
publishPublicSnapshot();

app.listen(PORT, () => {
  console.log(`BazarDor BD local backend running on http://localhost:${PORT}`);
});
