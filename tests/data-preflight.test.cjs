/* eslint-disable @typescript-eslint/no-require-imports -- Node test runner entry point. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { ENV_NAMES, loadApiEnvironment, parseSourceSelection } = require('../scripts/api-environment');
const {
    assertRequiredConfiguration,
    classifyKindergartenResponse,
    runPreflight,
} = require('../scripts/data-preflight');

test('default collection requires both sources; partial collection must be explicit', () => {
    assert.deepEqual(parseSourceSelection([]), { kindergarten: true, childcare: true, mode: 'all' });
    assert.deepEqual(parseSourceSelection(['--only=kindergarten']), { kindergarten: true, childcare: false, mode: 'kindergarten' });
    assert.deepEqual(parseSourceSelection(['--only=childcare']), { kindergarten: false, childcare: true, mode: 'childcare' });
    assert.throws(() => parseSourceSelection(['--skip-childcare']), /알 수 없는 옵션/);
    assert.throws(() => parseSourceSelection(['--only=kindergarten', '--only=childcare']), /하나만/);
});

test('.env.local loading is shared and existing environment variables keep precedence', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yourpick-env-'));
    const envFile = path.join(dir, '.env.local');
    fs.writeFileSync(envFile, `${ENV_NAMES.kindergarten}=file-kinder\n${ENV_NAMES.childcare}=file-childcare\n`);
    try {
        const loaded = loadApiEnvironment({ envFile, env: { [ENV_NAMES.childcare]: 'runtime-childcare' } });
        assert.equal(loaded.kindergartenKey, 'file-kinder');
        assert.equal(loaded.childcareKey, 'runtime-childcare');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('missing configuration fails before any API request, without exposing a key', async () => {
    let requests = 0;
    const checks = {
        requestKindergarten: async () => { requests++; return { kinderInfo: [] }; },
        requestChildcare: async () => { requests++; return '<response />'; },
    };
    await assert.rejects(
        runPreflight({
            config: { kindergartenKey: 'secret-kindergarten', childcareKey: '' },
            selection: parseSourceSelection([]),
            checks,
        }),
        (error) => error.exitCode === 2 && !error.message.includes('secret-kindergarten') && /CHILDCARE_API_KEY/.test(error.message),
    );
    assert.equal(requests, 0);
});

test('explicit partial mode requires and checks only the selected source', async () => {
    assert.doesNotThrow(() => assertRequiredConfiguration(
        { kindergartenKey: 'kindergarten-key', childcareKey: '' },
        parseSourceSelection(['--only=kindergarten']),
    ));
    let childcareCalled = false;
    const result = await runPreflight({
        config: { kindergartenKey: 'kindergarten-key', childcareKey: '' },
        selection: parseSourceSelection(['--only=kindergarten']),
        checks: {
            requestKindergarten: async () => ({ kinderInfo: [{ kindercode: 'test' }] }),
            requestChildcare: async () => { childcareCalled = true; return ''; },
        },
    });
    assert.deepEqual(result, { kindergarten: 'ok' });
    assert.equal(childcareCalled, false);
});

test('mock API responses reject authentication failures and accept valid schemas', async () => {
    assert.equal(classifyKindergartenResponse({ kinderInfo: [] }).kind, 'ok');
    assert.equal(classifyKindergartenResponse({ kinderInfo: 'invalid key' }).kind, 'fatal');
    assert.equal(classifyKindergartenResponse({ resultCode: 'AUTH_ERROR', message: 'invalid key' }).kind, 'fatal');

    const selection = parseSourceSelection([]);
    const config = { kindergartenKey: 'never-print-k', childcareKey: 'never-print-c' };
    const ok = await runPreflight({
        config,
        selection,
        checks: {
            requestKindergarten: async () => ({ kinderInfo: [{ kindercode: 'K1' }] }),
            requestChildcare: async () => '<response><item><stcode>C1</stcode></item></response>',
        },
    });
    assert.deepEqual(ok, { kindergarten: 'ok', childcare: 'ok' });

    await assert.rejects(
        runPreflight({
            config,
            selection,
            checks: {
                requestKindergarten: async () => ({ kinderInfo: [] }),
                requestChildcare: async () => '<response><errcode>INFO-400</errcode></response>',
            },
        }),
        (error) => error.exitCode === 3
            && /INFO-400/.test(error.message)
            && !error.message.includes(config.kindergartenKey)
            && !error.message.includes(config.childcareKey),
    );
});

test('childcare preflight accepts XML and INFO-200 but rejects empty or plain-text bodies', async () => {
    const selection = parseSourceSelection(['--only=childcare']);
    const config = { kindergartenKey: '', childcareKey: 'never-print-c' };
    const run = body => runPreflight({
        config,
        selection,
        checks: {
            requestKindergarten: async () => assert.fail('must not request kindergarten API'),
            requestChildcare: async () => body,
        },
    });

    assert.deepEqual(await run('<response><item><stcode>C1</stcode></item></response>'), { childcare: 'ok' });
    assert.deepEqual(await run('<?xml version="1.0" encoding="UTF-8"?>\n<response>\n<item><stcode>C1</stcode></item>\n</response>'), { childcare: 'ok' });
    assert.deepEqual(await run('<response><errcode>INFO-200</errcode></response>'), { childcare: 'ok' });

    for (const body of ['', '   \n', 'Service temporarily unavailable', 'high traffic, try later', '<html><body>error</body></html>', undefined]) {
        await assert.rejects(
            run(body),
            (error) => error.exitCode === 3
                && /빈 응답|XML이 아닌 응답/.test(error.message)
                && !error.message.includes(config.childcareKey),
            `body ${JSON.stringify(body)} must fail preflight`,
        );
    }
    await assert.rejects(run('<response><errcode>INFO-100</errcode></response>'), /INFO-100/);
});

test('collector classification keeps plain-text traffic replies non-fatal', () => {
    const { classifyChildcareResponse } = require('../scripts/data-preflight');
    assert.equal(classifyChildcareResponse('high traffic, try later').kind, 'ok');
});

test('a missing key exits before touching existing data or fetch history', () => {
    const root = path.resolve(__dirname, '..');
    const manifest = path.join(root, 'public/data/fetch-manifest.json');
    const before = crypto.createHash('sha256').update(fs.readFileSync(manifest)).digest('hex');
    const { run } = require('../scripts/fetch-data');
    return assert.rejects(
        run([], {
            config: { kindergartenKey: '', childcareKey: '' },
            checks: {
                requestKindergarten: async () => assert.fail('must not request kindergarten API'),
                requestChildcare: async () => assert.fail('must not request childcare API'),
            },
        }),
        (error) => {
            const after = crypto.createHash('sha256').update(fs.readFileSync(manifest)).digest('hex');
            assert.equal(error.exitCode, 2);
            assert.equal(after, before);
            assert.doesNotMatch(error.message, /key=[^&\s]+/i);
            return true;
        },
    );
});

test('staged collection rejects a large regional count drop before commit', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yourpick-stage-'));
    const existing = path.join(root, 'existing');
    const staged = path.join(root, 'staged');
    fs.mkdirSync(existing);
    fs.mkdirSync(staged);
    const regions = [{ sidoCode: '11', sidoName: '서울특별시', sggList: [{ sggCode: '11110', sggName: '종로구' }] }];
    const records = (count, source) => Array.from({ length: count }, (_, index) => ({
        id: `${source === '유치원' ? 'K' : 'C'}${1000 + index}`,
        name: `${source} 테스트 ${index + 1}`,
        address: '서울특별시 종로구 테스트로 1',
        source,
    }));
    fs.writeFileSync(path.join(staged, 'regions.json'), JSON.stringify(regions));
    fs.writeFileSync(path.join(existing, '11_11110.json'), JSON.stringify(records(10, '유치원')));
    fs.writeFileSync(path.join(existing, '11_11110_childcare.json'), JSON.stringify(records(10, '어린이집')));
    fs.writeFileSync(path.join(staged, '11_11110.json'), JSON.stringify(records(5, '유치원')));
    fs.writeFileSync(path.join(staged, '11_11110_childcare.json'), JSON.stringify(records(10, '어린이집')));
    try {
        const { validateStagedCollection } = require('../scripts/fetch-data');
        assert.throws(() => validateStagedCollection(staged, existing), /기관 수 감소 검증/);
        fs.writeFileSync(path.join(staged, '11_11110.json'), JSON.stringify(records(10, '유치원')));
        assert.doesNotThrow(() => validateStagedCollection(staged, existing));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('a region whose count collapsed keeps its old file while other regions are refreshed', () => {
    const { holdShrunkRegions, validateStagedCollection, MAX_HELD_REGIONS } = require('../scripts/fetch-data');
    const records = (count, tag) => Array.from({ length: count }, (_, index) => ({
        id: `K${tag}${1000 + index}`, name: `유치원 테스트 ${tag}-${index + 1}`, address: '테스트로 1', source: '유치원',
    }));
    const setup = (sggCodes) => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yourpick-hold-'));
        const existing = path.join(root, 'existing');
        const staged = path.join(root, 'staged');
        fs.mkdirSync(existing);
        fs.mkdirSync(staged);
        const regions = [{ sidoCode: '48', sidoName: '테스트도', sggList: sggCodes.map(sggCode => ({ sggCode, sggName: `시${sggCode}` })) }];
        fs.writeFileSync(path.join(staged, 'regions.json'), JSON.stringify(regions));
        const write = (dir, name, list) => fs.writeFileSync(path.join(dir, name), JSON.stringify(list));
        const read = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
        return { root, existing, staged, write, read };
    };

    // 한 지역만 18 → 12 로 줄고, 다른 지역은 20 → 21 로 늘었다.
    const one = setup(['48240', '48250']);
    try {
        for (const code of ['48240', '48250']) {
            one.write(one.existing, `48_${code}_childcare.json`, records(100, `c${code}`));
            one.write(one.staged, `48_${code}_childcare.json`, records(100, `c${code}`));
        }
        one.write(one.existing, '48_48240.json', records(18, 'old'));
        one.write(one.staged, '48_48240.json', records(12, 'new'));
        one.write(one.existing, '48_48250.json', records(20, 'old'));
        one.write(one.staged, '48_48250.json', records(21, 'new'));
        const fetched = new Set(['48_48240.json', '48_48250.json', '48_48240_childcare.json', '48_48250_childcare.json']);

        const held = holdShrunkRegions(one.staged, one.existing, fetched);
        assert.deepEqual(held, [{ file: '48_48240.json', before: 18, now: 12 }]);
        assert.equal(fetched.has('48_48240.json'), false, '유지한 파일은 반영·수집 기록 대상에서 빠진다');
        assert.equal(fetched.has('48_48250.json'), true);
        assert.equal(one.read(one.staged, '48_48240.json')[0].id, 'Kold1000', '옛 데이터로 되돌린다');
        assert.equal(one.read(one.staged, '48_48250.json').length, 21);
        assert.doesNotThrow(() => validateStagedCollection(one.staged, one.existing));
    } finally {
        fs.rmSync(one.root, { recursive: true, force: true });
    }

    // 급감 지역이 상한보다 많으면 아무것도 유지하지 않고, 뒤의 검증이 수집을 중단한다.
    const codes = Array.from({ length: MAX_HELD_REGIONS + 1 }, (_, index) => String(48100 + index));
    const many = setup([...codes, '48900']);
    try {
        for (const code of [...codes, '48900']) {
            many.write(many.existing, `48_${code}_childcare.json`, records(100, `c${code}`));
            many.write(many.staged, `48_${code}_childcare.json`, records(100, `c${code}`));
            many.write(many.existing, `48_${code}.json`, records(10, `o${code}`));
            many.write(many.staged, `48_${code}.json`, records(code === '48900' ? 10 : 5, `n${code}`));
        }
        const fetched = new Set(codes.map(code => `48_${code}.json`));
        assert.deepEqual(holdShrunkRegions(many.staged, many.existing, fetched), []);
        assert.equal(fetched.size, codes.length);
        assert.throws(() => validateStagedCollection(many.staged, many.existing), /기관 수 감소 검증/);
    } finally {
        fs.rmSync(many.root, { recursive: true, force: true });
    }

    // 전체 합계가 급감하면 지역 하나뿐이어도 유지하지 않는다.
    const total = setup(['48240']);
    try {
        total.write(total.existing, '48_48240.json', records(18, 'old'));
        total.write(total.staged, '48_48240.json', records(12, 'new'));
        total.write(total.existing, '48_48240_childcare.json', records(30, 'c'));
        total.write(total.staged, '48_48240_childcare.json', records(30, 'c'));
        const fetched = new Set(['48_48240.json']);
        assert.deepEqual(holdShrunkRegions(total.staged, total.existing, fetched), []);
        assert.throws(() => validateStagedCollection(total.staged, total.existing), /기관 수 감소 검증/);
    } finally {
        fs.rmSync(total.root, { recursive: true, force: true });
    }
});

test('static build remains independent from API collection', () => {
    const pkg = require('../package.json');
    assert.doesNotMatch(pkg.scripts['build:static'], /fetch-data|data:fetch|preflight/);
});
