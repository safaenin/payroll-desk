import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { applicationDefault } from 'firebase-admin/app';

const project = process.env.VITE_FIREBASE_PROJECT_ID;
const region = 'asia-south1';
const service = 'payroll-team';
const config = JSON.parse(readFileSync('wrangler.json', 'utf8'));
if (project !== config.name || !process.env.VITE_OWNER_UID || process.env.FIRESTORE_EMULATOR_HOST)
  throw Error('Check the production Firebase project, owner and emulator settings.');

// Scope the CLI login to this process. The runtime uses its own service identity.
const credential = applicationDefault();
async function gcloud(...args) {
  const { access_token } = await credential.getAccessToken();
  const result = spawnSync('gcloud', [...args, '--project=' + project, '--quiet'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, CLOUDSDK_AUTH_ACCESS_TOKEN: access_token },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
  return result.stdout.trim();
}

const number = await gcloud('projects', 'describe', project, '--format=value(projectNumber)');
const origin = 'https://' + service + '-' + number + '.' + region + '.run.app';
if (origin !== config.vars.TEAM_API_ORIGIN) throw Error('Check the Worker Cloud Run origin.');

await gcloud(
  'services',
  'enable',
  'run.googleapis.com',
  'cloudbuild.googleapis.com',
  'artifactregistry.googleapis.com',
  'iam.googleapis.com',
);

const accounts = await gcloud('iam', 'service-accounts', 'list', '--format=value(email)');
async function identity(name, role) {
  const email = name + '@' + project + '.iam.gserviceaccount.com';
  if (!accounts.split('\n').includes(email)) {
    await gcloud('iam', 'service-accounts', 'create', name, '--display-name=' + name);
  }
  await gcloud(
    'projects',
    'add-iam-policy-binding',
    project,
    '--member=serviceAccount:' + email,
    '--role=' + role,
    '--condition=None',
    '--format=none',
  );
  return email;
}
const runtime = await identity(service, 'roles/datastore.user');
const builder = await identity(service + '-build', 'roles/run.builder');
const variables = [
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_OWNER_UID',
  'VITE_ADMIN_UIDS',
  'TEAM_ACCOUNT_ID',
  'DRIVE_CLIENT_ID',
  'DRIVE_REDIRECT_URI',
  'DRIVE_OWNER_EMAIL',
]
  .filter((key) => process.env[key])
  .map((key) => {
    const value = process.env[key];
    if (/[|\r\n]/.test(value)) throw Error('Invalid value for ' + key);
    return key + '=' + value;
  });

// The application authenticates Firebase and Team tokens, including public first sign-in.
await gcloud(
  'run',
  'deploy',
  service,
  '--source=.',
  '--region=' + region,
  '--service-account=' + runtime,
  '--build-service-account=projects/' + project + '/serviceAccounts/' + builder,
  '--min=0',
  '--max=3',
  '--cpu=1',
  '--cpu-throttling',
  '--concurrency=8',
  '--memory=512Mi',
  '--no-invoker-iam-check',
  '--update-env-vars=^|^' + variables.join('|'),
  ...(process.env.DRIVE_SECRET_VERSION
    ? [
        '--update-secrets=DRIVE_CLIENT_SECRET=payroll-team-drive-oauth:' +
          process.env.DRIVE_SECRET_VERSION,
      ]
    : []),
);

const response = await fetch(origin + '/api/team/list', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: '{}',
  redirect: 'manual',
  signal: AbortSignal.timeout(30000),
});
if (response.status !== 401 || (await response.json()).error !== 'Admin sign-in required.')
  throw Error('Unexpected Team API response: ' + response.status);
console.log('Verified the Team sign-in check at', origin);
