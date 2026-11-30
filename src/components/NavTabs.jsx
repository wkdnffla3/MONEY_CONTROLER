/** 페이지 탭: 가계부 / 내역 / 장보기 / 할 일 / 리포트 / 게시판 (주소 #list, #shopping, #todo, #report, #board 로 바로 열 수 있음) */
export default function NavTabs({ page, onChange, cartCount = 0, todoCount = 0, dueCount = 0 }) {
  const tabs = [
    ['ledger', '가계부', null],
    ['list', '내역', null],
    ['shopping', '장보기', todoCount + cartCount || null],
    ['todo', '할 일', dueCount || null], // 오늘까지이거나 지난 것
    ['report', '리포트', null],
    ['board', '게시판', null],
  ];
  return (
    <nav className="nav-tabs" aria-label="페이지">
      {tabs.map(([key, label, badge]) => (
        <button key={key} type="button" aria-current={page === key ? 'page' : undefined} onClick={() => onChange(key)}>
          {label}{badge ? <span className="badge">{badge}</span> : null}
        </button>
      ))}
    </nav>
  );
}
