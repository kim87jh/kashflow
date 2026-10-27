import Link from 'next/link';
type Formula = { name: string; formula: string; note?: string };
type Section = { href: string; title: string; items: Formula[] };
// Short, plain explanations of every number the app calculates.
const sections: Section[] = [
  {
    href: '/',
    title: '대시보드',
    items: [
      {
        name: '현재 현금 잔액',
        formula: '계좌 시작 잔액 + 기준일 이후 입금 − 출금',
        note: '신용카드 사용액은 결제일에 빠져요. 투자 평가금액은 더하지 않아요.',
      },
      {
        name: '이번 달 실제 지출',
        formula: '지출 + 부채·할부 상환 − 환불',
        note: '계좌 간 이체는 빼요.',
      },
      { name: '예정 포함 지출', formula: '이번 달 실제 지출 + 아직 안 낸 이번 달 일정' },
      { name: '다음 달 예상 지출', formula: '다음 달 정기 지출 + 상환 예정' },
      {
        name: '이번 달 말 예상 현금',
        formula: '현재 현금 + 남은 예정 수입 − 남은 예정 지출 · 카드 대금 · 연체',
      },
      {
        name: '이번 달 가용 생활비',
        formula: '월 수입 − 부채·할부 상환 − 정기 지출',
        note: '지난달 필수 지출보다 적으면 위험, 그보다 10% 이내로 많으면 주의, 그 이상이면 여유.',
      },
    ],
  },
  {
    href: '/transactions',
    title: '지출',
    items: [
      { name: '이번 달 지출', formula: '지출 + 부채·할부 상환 − 환불' },
      {
        name: '신용카드 지출',
        formula: '쓴 날 지출로 집계 · 통장에서는 결제일에 차감',
      },
      {
        name: '외화 결제 (USD · JPY · EUR)',
        formula: '원화 예상 = 외화 금액 × 기준환율 × (1 + 해외결제 수수료%)',
        note: '기준환율은 결제일(없으면 직전 영업일) 공시 환율, 수수료 기본값 1.4%. 카드사는 매출 접수일 환율로 청구하니 청구서의 원화 금액으로 고쳐 주세요.',
      },
      {
        name: '엑셀 업로드',
        formula: '날짜 · 금액 · 카테고리 (+ 결제수단 · 계좌 · 메모)',
        note: '양식을 내려받아 쓰거나, 카드사 내역의 이용일 · 이용금액 · 가맹점 열도 읽어요.',
      },
    ],
  },
  {
    href: '/budgets',
    title: '예산',
    items: [
      { name: '남은 한도', formula: '카테고리 한도 − 카테고리 순지출' },
      { name: '% 한도', formula: '월 수입 × 입력한 % ÷ 100', note: '원 단위 반올림.' },
      { name: '한도 임박', formula: '쓴 돈 ≥ 한도의 80%', note: '막대가 주황색으로 바뀌어요.' },
      { name: '한도 초과', formula: '쓴 돈 − 한도', note: '막대의 빨간 빗금 구간.' },
      {
        name: '적용 범위',
        formula: '매월 반복 · 이번 달만 · 한도 미설정',
        note: '이번 달만은 다음 달에 다시 설정해야 해요. 남은 한도는 이월되지 않아요.',
      },
    ],
  },
  {
    href: '/subscriptions',
    title: '정기 납부',
    items: [
      { name: '월 환산 비용', formula: '연 결제는 금액 ÷ 12 · 월 결제는 그대로' },
      { name: '정기 지출 합계', formula: '활성 정기 지출의 월 환산 비용 합계 · 연 = 월 × 12' },
      { name: '실제 지출 반영', formula: '결제한 달에 실제 청구액 한 번만' },
      {
        name: '카드 결제',
        formula: '지출은 결제일에 · 통장 출금은 신용카드 결제일에',
        note: '체크카드와 계좌 자동이체는 결제일에 바로 출금돼요.',
      },
      {
        name: '일시 정지 · 종료',
        formula: '정지일 · 종료일부터 결제가 잡히지 않음 (재개일부터 다시 잡힘)',
      },
      {
        name: '요금제 변경',
        formula: '변경일 차액 1회 + 새 요금제 (첫 결제일부터 반복)',
        note: '참고용 남은 가치 = 기존 금액 × 남은 일수 ÷ 결제 기간 일수. 실제 차액은 직접 입력하고, 변경 내역은 카드에 남아요.',
      },
    ],
  },
  {
    href: '/debts',
    title: '부채 · 할부',
    items: [
      { name: '월 예상 이자', formula: '회차 시작 원금 × 연 이율 ÷ 12' },
      { name: '원금 상환', formula: '납입액 − 이자 − 수수료' },
      { name: '남은 원금', formula: '등록 원금 − 상환한 원금 합계' },
      { name: '월 상환 비용', formula: '다 갚지 않은 항목의 월 납입액 합계' },
      {
        name: '카테고리별 막대',
        formula: '채움 = 갚은 원금 ÷ (갚은 원금 + 남은 원금)',
        note: '갚은 원금 = 최초 대출액(없으면 등록 원금) − 남은 원금.',
      },
      {
        name: '상환 반영',
        formula: '지난 상환일 = 계산한 금액을 낸 것으로 봄 (미지불 · 금액 수정만 저장)',
        note: '실제 돈은 지출의 카드 대금이나 계좌 이체로 잡히므로 상환을 따로 기록하지 않아요.',
      },
      {
        name: '현재 회차',
        formula: '원금 기준일 이후 지난 상환일 수 · 총 회차 = 낸 회차 + 남은 예상 회차',
      },
      {
        name: '지난 회차 납부액',
        formula: '이자 = 남은 원금 × 연 이율 ÷ 12 · 원금 = 납부액 − 이자',
        note: '금액을 고치거나 미지불로 바꾸면 이후 회차의 남은 원금이 다시 계산돼요.',
      },
      {
        name: '신용카드 할부',
        formula: '월 납입액 = 원금 ÷ 개월 수 (무이자) · 카드 결제일에 카드 계좌에서 출금',
        note: '첫 청구일 = 구매일이 속한 이용 기간의 다음 결제일.',
      },
    ],
  },
  {
    href: '/accounts',
    title: '계좌 · 카드',
    items: [
      { name: '계좌 잔액', formula: '시작 잔액 + 입금 − 출금 − 지난 카드 대금' },
      {
        name: '신용카드 청구',
        formula: '마감일까지 쓴 금액 + 그달 할부금 → 다음 결제일에 연결 계좌에서 출금',
        note: '예: 말일 마감 · 14일 결제면 10월 사용분이 11월 14일에 빠져요.',
      },
      { name: '체크카드 · 현금', formula: '쓴 날 연결 계좌에서 바로 출금' },
    ],
  },
  {
    href: '/income',
    title: '수입',
    items: [
      { name: '월 수입', formula: '받은 수입 + 이번 달 받을 예정 수입' },
      {
        name: '매월 받는 수입',
        formula: '매월 입금일에 받을 예정 수입으로 잡힘 → 입금 확인 시 받은 수입',
        note: '짧은 달은 그달 말일에 들어오는 것으로 계산해요.',
      },
      { name: '입금 계좌별', formula: '계좌마다 받은 수입 + 받을 예정 수입' },
    ],
  },
  {
    href: '/investments',
    title: '투자 자산',
    items: [
      { name: '평가금액', formula: '보유 수량 × 현재가' },
      { name: '평가손익', formula: '평가금액 − 보유 수량 × 평균 매수가' },
      { name: '원화 환산', formula: '달러 금액 × 기준환율', note: '실제 환전 체결가는 아니에요.' },
    ],
  },
  {
    href: '/wishlist',
    title: '위시리스트',
    items: [
      {
        name: '탭별 합계',
        formula: '그 탭에 있는 상품 가격 합계',
        note: '가격이 없는 상품은 빼요.',
      },
    ],
  },
];
export default function ManualPage() {
  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <h1>매뉴얼</h1>
          <p className="muted">메뉴마다 숫자가 어떻게 계산되는지 짧게 정리했어요.</p>
        </div>
      </div>
      <nav className="manual-toc" aria-label="매뉴얼 목차">
        {sections.map((s) => (
          <a key={s.href} href={`#manual-${s.title}`} className="category-choice">
            {s.title}
          </a>
        ))}
      </nav>
      <div className="manual-grid">
        {sections.map((s) => (
          <section key={s.href} className="card manual-card" id={`manual-${s.title}`}>
            <div className="card-head">
              <h2>{s.title}</h2>
              <Link href={s.href} className="text-action">
                메뉴로 가기
              </Link>
            </div>
            <dl className="card-body manual-list">
              {s.items.map((item) => (
                <div key={item.name} className="manual-item">
                  <dt>{item.name}</dt>
                  <dd>
                    <code className="manual-formula">{item.formula}</code>
                    {item.note && <p className="item-meta">{item.note}</p>}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </div>
  );
}
