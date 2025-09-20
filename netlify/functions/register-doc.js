const {Storage} = require('@google-cloud/storage');

function getStorage() {
  const key = process.env.GCP_SERVICE_ACCOUNT_JSON;
  if (!key) throw new Error('GCP_SERVICE_ACCOUNT_JSON missing');
  const creds = JSON.parse(key);
  return new Storage({ credentials: creds });
}

async function readJson(storage, bucket, path) {
  try {
    const [buf] = await storage.bucket(bucket).file(path).download();
    return JSON.parse(buf.toString('utf8'));
  } catch (_) {
    return { documents: [] };
  }
}

exports.handler = async (event) => {
  try {
    if (event.httpMethod === 'OPTIONS') {
      return {
        statusCode: 204,
        headers: {
          'Access-Control-Allow-Origin': process.env.ALLOWED_ORIGIN || '*',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Allow-Methods': 'POST, OPTIONS'
        },
        body: ''
      };
    }

    if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'Method Not Allowed' };

    const corsHeaders = { 'Access-Control-Allow-Origin': process.env.ALLOWED_ORIGIN || '*' };
    const body = JSON.parse(event.body || '{}');
    const { cerId, meta } = body;
    if (!cerId || !meta) return { statusCode: 400, headers: corsHeaders, body: 'cerId and meta required' };

    const bucket = process.env.GCS_BUCKET;
    const storage = getStorage();

    const docsPath = `cer/${cerId}/docs/docs.json`;
    const json = await readJson(storage, bucket, docsPath);
    json.documents = Array.isArray(json.documents) ? json.documents : [];

    const id = meta.id || `${meta.type || 'documento'}_${Date.now()}`;
    const entry = { ...meta, id };
    json.documents = json.documents.filter(d => d.id !== id);
    json.documents.push(entry);
    json.documents.sort((a,b)=>String(b.date_iso||'').localeCompare(String(a.date_iso||'')));

    const file = storage.bucket(bucket).file(docsPath);
    await file.save(Buffer.from(JSON.stringify(json, null, 2), 'utf8'), { contentType: 'application/json' });

    return { statusCode: 200, headers: corsHeaders, body: JSON.stringify({ ok: true, id }) };
  } catch (e) {
    return { statusCode: 500, body: e.message };
  }
};
