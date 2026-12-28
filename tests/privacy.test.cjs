/* eslint-disable @typescript-eslint/no-require-imports -- Node test runner entry point. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { countPersonalData, scrubPersonalData } = require('../scripts/personal-data.cjs');
const { findPersonalData } = require('../scripts/check-data-privacy.cjs');
const { childcareApiUrl } = require('../scripts/api-environment');

// 아래 번호·주소는 모두 지어낸 값이다.
const FAKE_MOBILE = ['010', '0000', '0000'].join('-');
const FAKE_EMAIL = ['someone', 'example.com'].join('@');

test('mobile and e-mail shapes are detected, public landlines and ids are not', () => {
    for (const value of [FAKE_MOBILE, FAKE_MOBILE.replaceAll('-', ''), '+82 10-0000-0000', `문의 ${FAKE_MOBILE} 원장`]) {
        assert.equal(countPersonalData(value).mobile, 1, value);
    }
    assert.equal(countPersonalData(FAKE_EMAIL).email, 1);
    for (const value of ['02-000-0000', '031-000-0000', '070-0000-0000', '37.01012345678', '11010000001', 'a1b2-c01012345678', 37.01012345678]) {
        assert.deepEqual(countPersonalData(value), { mobile: 0, email: 0 }, String(value));
    }
});

test('generation step removes personal data from every text field', () => {
    const [row] = scrubPersonalData([{ name: '테스트 어린이집', phone: FAKE_MOBILE, address: `서울시 테스트로 1 (${FAKE_MOBILE})`, capacity: 20 }]);
    assert.equal(row.phone, '-');
    assert.equal(row.capacity, 20);
    assert.deepEqual(countPersonalData(row), { mobile: 0, email: 0 });
});

test('publication check fails on a synthetic number in a data file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yourpick-privacy-'));
    try {
        fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify([{ phone: FAKE_MOBILE }]));
        assert.equal(findPersonalData(dir).length, 1);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

// 월간 갱신(scheduler)은 커밋 전에 npm test 를 돌리므로 이 시험이 커밋 전 검사 역할을 한다.
test('committed public data contains no mobile number or e-mail', () => {
    const found = findPersonalData(path.resolve(__dirname, '../public/data'));
    assert.deepEqual(found.map(f => ({ file: path.basename(f.file), mobile: f.mobile, email: f.email })), []);
});

test('childcare API uses HTTPS unless explicitly overridden', () => {
    assert.match(childcareApiUrl({}), /^https:/);
    assert.match(childcareApiUrl({ CHILDCARE_API_INSECURE_HTTP: '1' }), /^http:/);
});

test('client source never reads an API key and no key literal is committed in scripts', () => {
    const root = path.resolve(__dirname, '..');
    const walk = dir => fs.readdirSync(dir, { withFileTypes: true })
        .flatMap(e => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
    for (const file of walk(path.join(root, 'src'))) {
        const code = fs.readFileSync(file, 'utf8');
        const envNames = [...code.matchAll(/process\.env\.([A-Z0-9_]+)/g)].map(m => m[1]);
        assert.deepEqual(envNames.filter(n => n !== 'NEXT_PUBLIC_BASE_PATH' && n !== 'NODE_ENV'), [], file);
    }
    for (const file of walk(path.join(root, 'scripts')).filter(f => /\.(c?js)$/.test(f))) {
        assert.ok(!/[?&]key=[A-Za-z0-9]{16,}/.test(fs.readFileSync(file, 'utf8')), path.basename(file));
    }
});

test('clear-all removes every saved input key used by the stores', () => {
    const root = path.resolve(__dirname, '../src');
    const listed = fs.readFileSync(path.join(root, 'utils/savedInputs.ts'), 'utf8');
    for (const file of fs.readdirSync(path.join(root, 'store'))) {
        const code = fs.readFileSync(path.join(root, 'store', file), 'utf8');
        for (const m of code.matchAll(/name: '(yourpick-[a-z-]+)'/g)) assert.ok(listed.includes(`'${m[1]}'`), m[1]);
    }
});

test('a mobile number right after a phone label or letters is caught', () => {
    const joined = FAKE_MOBILE.replaceAll('-', '');
    for (const value of [`HP${FAKE_MOBILE}`, `tel${FAKE_MOBILE}`, `H.P${FAKE_MOBILE}`, `원장${joined}`, `HP${joined}`, `tel:${joined}`]) {
        assert.equal(countPersonalData(value).mobile, 1, value);
    }
    assert.equal(countPersonalData(`a1b2-c${joined}`).mobile, 0);
});

test('no collection script builds a plain-HTTP childcare API address', () => {
    const scripts = path.join(__dirname, '..', 'scripts');
    for (const name of fs.readdirSync(scripts).filter(n => n.endsWith('.js'))) {
        assert.doesNotMatch(fs.readFileSync(path.join(scripts, name), 'utf8'), /http:\/\/api\.childcare\.go\.kr/, name);
    }
});

const { countLooseMobile } = require('../scripts/check-data-privacy.cjs');
const [A, B, C] = FAKE_MOBILE.split('-');
const WIDE = text => text.replace(/\d/g, d => String.fromCharCode(0xff10 + Number(d)));

test('slashes, unicode dashes and full-width digits are caught and removed', () => {
    const variants = ['/', ' / ', '‐', '‑', '–', '—', '―', '－', '\u00a0', '·', '\u200b-'].map(sep => [A, B, C].join(sep));
    variants.push(WIDE(FAKE_MOBILE), WIDE(FAKE_MOBILE.replaceAll('-', '')));
    for (const value of variants) {
        assert.equal(countPersonalData(`연락 ${value}`).mobile, 1, JSON.stringify(value));
        assert.equal(countLooseMobile(`연락 ${value}`), 1, JSON.stringify(value));
        assert.equal(scrubPersonalData(`연락 ${value} 끝`), '연락  끝', JSON.stringify(value));
    }
});

test('the publish gate also catches shapes the generation filter misses', () => {
    for (const value of [`${A}_${B}_${C}`, `${A} - ${B} - ${C}`, `${A}${B.slice(0, 2)}-${B.slice(2)}${C}`, `ab${A}${B}${C}`, `(${A}) | ${B}${C}`]) {
        assert.equal(countLooseMobile(value), 1, value);
    }
});

test('representative numbers, business numbers, postal codes, coordinates and dates pass', () => {
    const values = [
        '1588-0000', '1544-0000', '02-000-0000', '02-0100-0000', '031-000-0000', '070-0000-0000', '0507-0000-0000',
        '101-81-23456', '01012', '우 01012 서울', '(01012) 서울특별시', '37.5665, 126.9780', '37.01012345678',
        '2026-01-09 2026-02-01', '2026.01.01~2026.01.09', '11010000001', '09:00~18:00',
    ];
    for (const value of values) {
        assert.equal(countLooseMobile(value), 0, value);
        assert.equal(countPersonalData(value).mobile, 0, value);
    }
    assert.equal(countLooseMobile({ lat: 37.01012345678 }), 0);
});

test('the temporary plain-HTTP switch in the settings file reaches the URL the collectors use', () => {
    const { loadApiEnvironment } = require('../scripts/api-environment');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yp-settings-'));
    const file = path.join(dir, 'settings.txt');
    fs.writeFileSync(file, 'CHILDCARE_API_INSECURE_HTTP=1\n');
    assert.match(loadApiEnvironment({ envFile: file, env: {} }).childcareApiUrl, /^http:/);
    assert.match(loadApiEnvironment({ envFile: path.join(dir, 'none'), env: {} }).childcareApiUrl, /^https:/);
    fs.rmSync(dir, { recursive: true, force: true });
});

test('lists of landline numbers are not joined into a mobile number', () => {
    for (const value of [
        '031-821-0000 / 02-331-0000', '031-821-0000, 02-331-0000', '031-821-0000 02-331-0000', '031-821-0000/02-331-0000',
        '02-331-0000 | 031-821-0000 | 1588-0000', '041-821-0010 / 1588-0000', '8210-0000 / 02-331-0000',
        '10~12시', '010~020', '010 ~ 020호', '09:00~18:00, 10~11월',
    ]) {
        assert.equal(countLooseMobile(value), 0, value);
        assert.equal(countPersonalData(value).mobile, 0, value);
    }
    assert.equal(countLooseMobile(`02-331-0000 / ${FAKE_MOBILE}`), 1);
});

test('country code, bracket and tilde notations are caught by both checks', () => {
    for (const value of [`+82 (0)10-${B}-${C}`, `+82(0)10 ${B} ${C}`, `+82-10-${B}-${C}`, `0082-10-${B}-${C}`,
        `[${A}] ${B}-${C}`, `${A}~${B}~${C}`, `${A}～${B}～${C}`, `${A}ㅡ${B}ㅡ${C}`, `${A}_${B}_${C}`]) {
        assert.equal(countPersonalData(value).mobile, 1, value);
        assert.equal(countLooseMobile(value), 1, value);
        assert.equal(countPersonalData(scrubPersonalData(`가 ${value} 나`)).mobile, 0, value);
    }
});
