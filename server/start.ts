import { createServer } from 'node:http';
import { teamApi, cleanUp } from './api.ts';
import { getFirestore } from 'firebase-admin/firestore';
import { getApp } from 'firebase-admin/app';

if (!process.env.VITE_OWNER_UID || !process.env.VITE_FIREBASE_PROJECT_ID)
  throw Error('Set VITE_OWNER_UID and VITE_FIREBASE_PROJECT_ID on the Team server.');
const handler = teamApi(process.env);
const team = getFirestore(getApp('team')).collection('teams').doc(process.env.VITE_OWNER_UID!);
if (process.argv.includes('--cleanup')) await cleanUp(team);
else {
  let cleaning = false;
  async function purge() {
    if (cleaning) return;
    cleaning = true;
    try {
      await cleanUp(team);
    } catch {
      console.error(
        'Team cleanup failed. Run npm run team:cleanup after checking the database connection.',
      );
    } finally {
      cleaning = false;
    }
  }
  void purge();
  setInterval(purge, 24 * 60 * 60 * 1000).unref();
  createServer((req, res) => {
    if (req.url?.startsWith('/api/team/')) void handler(req, res);
    else {
      res.statusCode = 404;
      res.end();
    }
  }).listen(Number(process.env.PORT || 8080), process.env.TEAM_HOST || '127.0.0.1');
}
