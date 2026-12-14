const { randomBytes } = require('node:crypto');
const axios = require('axios');

const limit = 12;
const batchSize = 1 + 2 * limit;
const directory = ['Cloudberry', 'Snowwhisker', 'Icicle Fox', 'Mittenshire', 'Moonflake', 'Tinselbrook',
  'Frostberry', 'Comet Cove', 'Penguin Peak', 'Snowbell', 'Marshmallow', 'Twinklepine']
  .flatMap((name) => ['Academy', 'Elementary', 'High School'].map((type) => {
    const school = `${name} ${type}`;
    return { key: school, school, county: 'Snowglobe County', isd: 'Fictional Schools ISD' };
  }));

async function requestNumbers(signal) {
  const { data } = await axios.get('https://pg.hamy.app/v1/entropy/uint32', {
    params: { count: batchSize }, maxContentLength: 16384, maxRedirects: 0,
    signal: AbortSignal.any([signal, AbortSignal.timeout(1500)])
  });
  return data?.numbers;
}

async function generateRound(signal, getNumbers = requestNumbers) {
  let numbers;
  let randomSource = 'pg.hamy.app';
  try {
    numbers = await getNumbers(signal);
    if (!Array.isArray(numbers) || numbers.length !== batchSize ||
      !numbers.every((n) => Number.isInteger(n) && n >= 0 && n <= 0xffffffff)) {
      throw new Error('Invalid random number batch');
    }
  } catch (error) {
    if (signal.aborted) throw error;
    randomSource = 'local';
    const bytes = randomBytes(batchSize * 4);
    numbers = Array.from({ length: batchSize }, (_, i) => bytes.readUInt32LE(i * 4));
  }
  const pool = directory.slice();
  const entries = Array.from({ length: 1 + numbers[0] % limit }, (_, i) => {
    const [item] = pool.splice(numbers[1 + i * 2] % pool.length, 1);
    const closureStatus = ['Closed', 'Closed', '1 hour delay', '2 hour delay'][numbers[2 + i * 2] % 4];
    return { schoolName: item.school, closureStatus };
  });
  return { entries: entries.sort((a, b) => a.schoolName.localeCompare(b.schoolName)), randomSource };
}

module.exports = { directory, generateRound, batchSize };
