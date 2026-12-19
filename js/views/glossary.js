// 용어집 (data/glossary.json)
import { h, mount, topbar, loadData } from '../ui.js';

export async function glossaryView() {
  const { terms } = await loadData('glossary');
  const search = h('input', { class: 'input', type: 'search', placeholder: '용어 찾기', 'aria-label': '용어 찾기' });
  const box = h('div');

  const draw = () => {
    const q = search.value.trim();
    const items = terms.filter((t) => !q || (t.term + t.desc).includes(q));
    box.replaceChildren(items.length
      ? h('dl', { class: 'glossary' }, items.map((t) => [h('dt', {}, t.term), h('dd', {}, t.desc)]))
      : h('p', { class: 'empty' }, '찾는 용어가 없어요.'));
  };
  search.addEventListener('input', draw);

  mount(topbar('용어집', '#/learn'), h('main', { class: 'page' },
    h('h1', {}, '와인 용어집'),
    h('p', { class: 'muted' }, '모임에서 들은 말이 궁금할 때 찾아보세요.'),
    search,
    box,
  ));
  draw();
}
