const {Storage} = require('@google-cloud/storage');

function getStorage() {
  const key = process.env.GCP_SERVICE_ACCOUNT_JSON;
  if (!key) throw new Error('GCP_SERVICE_ACCOUNT_JSON missing');
  const creds = JSON.parse(key);
  return new Storage({ credentials: creds });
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
    const { cerId, filename, contentType = 'application/pdf' } = JSON.parse(event.body || '{}');
    if (!cerId || !filename) return { statusCode: 400, headers: corsHeaders, body: 'cerId and filename required' };

    const bucketName = process.env.GCS_BUCKET;
    if (!bucketName) throw new Error('GCS_BUCKET missing');

    const storage = getStorage();
    const filePath = `cer/${cerId}/docs/${filename}`;

    const [url] = await storage.bucket(bucketName).file(filePath).getSignedUrl({
      version: 'v4',
      action: 'write',
      expires: Date.now() + 10 * 60 * 1000,
      contentType
    });

    const publicUrl = `https://storage.googleapis.com/${bucketName}/${filePath}`;
    return { statusCode: 200, headers: corsHeaders, body: JSON.stringify({ uploadUrl: url, publicUrl }) };
  } catch (e) {
    return { statusCode: 500, body: e.message };
  }
};
