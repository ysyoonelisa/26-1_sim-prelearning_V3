let sessions = [];
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method === 'GET') {
    const adminPw = process.env.ADMIN_PASSWORD || 'admin2026';
    if (req.query.password !== adminPw) return res.status(401).json({ error: 'Unauthorized' });
    return res.status(200).json({ sessions });
  }
  if (req.method === 'POST') {
    const d = req.body;
    if (!d.studentCode || !d.scenarioNum) return res.status(400).json({ error: 'Missing fields' });
    const idx = sessions.findIndex(s => s.studentCode === d.studentCode && s.scenarioNum === d.scenarioNum);
    if (idx >= 0) sessions[idx] = d; else sessions.push(d);
    return res.status(200).json({ success: true, count: sessions.length });
  }
  if (req.method === 'DELETE') {
    const adminPw = process.env.ADMIN_PASSWORD || 'admin2026';
    if (req.query.password !== adminPw) return res.status(401).json({ error: 'Unauthorized' });
    sessions = [];
    return res.status(200).json({ success: true });
  }
  return res.status(405).json({ error: 'Method not allowed' });
}
