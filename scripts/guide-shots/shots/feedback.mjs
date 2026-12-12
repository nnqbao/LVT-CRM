// Góp ý (Ban giám hiệu + Administrator). Fixtures: harness/fixtures/feedback.js (fictional, anonymous).
const PARENT_TOKEN = 'GuideDemoParentLink0000000000001';

export default [
  {
    id: 'gy-gop-y',
    scenario: 'bgh',
    path: '/gop-y',
    height: 1500,
    actions: [{ click: { css: '.gy-tabs button', text: 'Góp ý từ phụ huynh' }, after: 600 }],
    callouts: [
      { n: 1, target: '.gy-tabs', pos: 'right' },
      { n: 2, target: '.gy-link-row', pos: 'left' },
      { n: 3, target: '.gy-link-actions', pos: 'left' },
      { n: 4, target: '.gy-stat-row', pos: 'tl' },
      { n: 5, target: '.gy-toolbar', pos: 'left' },
      { n: 6, target: { css: '.gy-item-actions', nth: 0 }, pos: 'right' },
    ],
    clip: { target: '.gy-page', pad: 16 },
    maxHeight: 1300,
    quality: 72,
  },
  {
    id: 'gy-gui-gop-y',
    scenario: 'signedout',
    path: `/gui-gop-y/${PARENT_TOKEN}`,
    waitFor: '.gy-public-form',
    width: 390,
    height: 900,
    actions: [
      { click: { css: '.gy-rate-stars button', nth: 3 }, after: 200 },
      { fill: '.gy-public-text textarea', value: 'Mong nhà trường gửi thực đơn bán trú hằng tuần cho phụ huynh.' },
    ],
    callouts: [
      { n: 1, target: '.gy-rate-stars', pos: 'right' },
      { n: 2, target: '.gy-public-text textarea', pos: 'right' },
      { n: 3, target: '.gy-public-submit', pos: 'right' },
    ],
    clip: { target: '.gy-public-card', pad: 8 },
  },
];
