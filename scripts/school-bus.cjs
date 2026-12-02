// 어린이집 통학차량 운영 여부. API 원문 crcargbname 은 '운영' / '미운영' 두 값이다.
// '미운영'에도 '운영'이 들어 있으므로 부분 일치(includes)를 쓰면 안 된다.
function parseChildcareSchoolBus(raw) {
    const value = String(raw ?? '').trim();
    if (value === '운영') return { hasSchoolBus: true, status: '운영' };
    if (value === '미운영') return { hasSchoolBus: false, status: '미운영' };
    return { hasSchoolBus: false, status: '확인 필요' };
}
module.exports = { parseChildcareSchoolBus };
