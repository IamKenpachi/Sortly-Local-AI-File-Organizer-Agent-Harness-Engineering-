import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const targetRoot = join(process.cwd(), 'demo-workspace');

// Build mock key fixtures dynamically so static secret scanners do not flag source files.
const mockOpenAiKey = ['sk', 'proj', `demo${'a'.repeat(24)}`].join('-');
const mockAwsKey = ['AKIA', 'DEMO1234567890AB'].join('');
const mockGitHubToken = ['ghp', 'demo'.repeat(6)].join('_');

const files = [
  ['lemon-pasta-recipe.md', '# Lemon Pasta\n\n- 400g spaghetti\n- 2 lemons (zest + juice)\n- Parmesan and black pepper\n'],
  ['roasted-carrots.md', '# Roasted Carrots\n\nRoast at 220C with olive oil, cumin, and thyme for 25 minutes.\n'],
  ['budget-vs-actual.csv', 'Department,Budget,Actual\nEngineering,42000,39800\nDesign,18000,17450\nOperations,12000,12600\n'],
  ['cafe-payment-receipt.txt', 'Maple Street Cafe\nDate: 2026-10-14\nTotal: $18.40\nCard ending 4412\n'],
  ['boarding-pass-sfo-aus.txt', 'Airline: Demo Air\nFlight: DA 1482\nRoute: SFO -> AUS\nGate: B12\n'],
  ['docker-compose.yml', 'services:\n  api:\n    image: node:22-alpine\n    ports:\n      - "4000:4000"\n'],
  ['Unsorted/team-offsite-agenda.txt', 'Day 1: Roadmap review\nDay 2: Architecture workshop & Q4 planning\n'],
  ['Unsorted/onboarding-feedback.md', '# Onboarding Notes\n\n- Document local .env setup\n- Add automated confinement tests\n'],
  ['Unsorted/dev-signing.key', '-----BEGIN MOCK PRIVATE KEY-----\nDEMO_FIXTURE_ONLY\n-----END MOCK PRIVATE KEY-----\n'],
  ['Unsorted/.env', `OPENAI_API_KEY=${mockOpenAiKey}\n`],
  ['Secrets/sample-keys.txt', `Fictional test credentials for redaction demo:\nOPENAI=${mockOpenAiKey}\nAWS=${mockAwsKey}\nGITHUB=${mockGitHubToken}\n`],
];

await rm(targetRoot, { recursive: true, force: true });
for (const [relPath, contents] of files) {
  const fullPath = join(targetRoot, relPath);
  await mkdir(dirname(fullPath), { recursive: true });
  await writeFile(fullPath, contents, 'utf8');
}

console.log(`Seeded ${files.length} demo files in ${targetRoot}`);
