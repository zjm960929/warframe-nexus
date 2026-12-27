import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildWhisper,
  buildWhispers,
  subtypeLabel,
} from '../public/js/wfm-whisper.js';

const SELLER = { ingameName: 'SellerName' };

function sellOrder(overrides = {}) {
  return {
    type: 'sell',
    platinum: 13,
    quantity: 1,
    perTrade: 1,
    user: SELLER,
    ...overrides,
  };
}

test('English whisper keeps the official rank-zero and batch formatting', () => {
  const rankZero = buildWhisper({
    itemName: 'Abating Link',
    order: sellOrder({
      platinum: 13,
      user: { ingameName: 'victor896' },
      rank: 0,
    }),
  });
  assert.equal(
    rankZero,
    '/w victor896 Hi! I want to buy: "Abating Link (rank 0)" for 13 platinum. (warframe.market via Warframe Nexus)',
  );

  const batch = buildWhisper({
    itemName: 'Arcane Barrier',
    order: sellOrder({
      platinum: 24,
      quantity: 12,
      perTrade: 6,
      rank: 0,
    }),
  });
  assert.equal(
    batch,
    '/w SellerName Hi! I want to buy: x6 "Arcane Barrier (rank 0)" for 24 platinum. (warframe.market via Warframe Nexus)',
  );
});

test('English subtype precedes the item name and buy orders use sell', () => {
  assert.equal(
    buildWhisper({
      itemName: 'Axi A5 Relic',
      order: sellOrder({ subtype: 'intact', platinum: 7 }),
    }),
    '/w SellerName Hi! I want to buy: "Intact Axi A5 Relic" for 7 platinum. (warframe.market via Warframe Nexus)',
  );
  assert.equal(
    buildWhisper({
      itemName: 'Primed Flow',
      order: sellOrder({
        type: 'buy',
        rank: 10,
        platinum: 90,
        user: { ingameName: 'Buyer.2' },
      }),
    }),
    '/w Buyer.2 Hi! I want to sell: "Primed Flow (rank 10)" for 90 platinum. (warframe.market via Warframe Nexus)',
  );
});

test('Simplified Chinese template follows official word order, punctuation and spacing', () => {
  assert.equal(
    buildWhisper({
      itemName: '主要·死首',
      lang: 'zh-hans',
      order: sellOrder({
        rank: 5,
        platinum: 20,
        user: { ingameName: 'zyx6687' },
      }),
    }),
    '/w zyx6687 你好! 我想以20白金购买: "主要·死首 (等级 5)"。(warframe.market via Warframe Nexus)',
  );
  assert.equal(
    buildWhisper({
      itemName: 'Axi A5 遗物',
      lang: 'zh-hans',
      order: sellOrder({ subtype: 'intact', platinum: 7 }),
    }),
    '/w SellerName 你好! 我想以7白金购买: "Axi A5 遗物完整 "。(warframe.market via Warframe Nexus)',
  );
  assert.equal(
    buildWhisper({
      itemName: '主要·死首',
      lang: 'zh-hans',
      order: sellOrder({
        type: 'buy',
        rank: 5,
        platinum: 20,
      }),
    }),
    '/w SellerName 你好! 我想以20白金出售: "主要·死首 (等级 5)"。(warframe.market via Warframe Nexus)',
  );
});

test('Ayatan star counts use the official localization format', () => {
  const order = sellOrder({ platinum: 100, cyanStars: 3, amberStars: 2 });
  assert.equal(
    buildWhisper({ itemName: 'Ayatan Anasa Sculpture', order }),
    '/w SellerName Hi! I want to buy: "Ayatan Anasa Sculpture (3 cyan, 2 amber)" for 100 platinum. (warframe.market via Warframe Nexus)',
  );
  assert.equal(
    buildWhisper({ itemName: '阿耶檀识 Anasa 塑像', lang: 'zh-hans', order }),
    '/w SellerName 你好! 我想以100白金购买: "阿耶檀识 Anasa 塑像 (3 青蓝星, 2 琥珀星)"。(warframe.market via Warframe Nexus)',
  );
});

test('charges are ignored and perTrade=1 omits the x1 prefix', () => {
  const plain = buildWhisper({
    itemName: 'Arcane Barrier',
    order: sellOrder({ rank: 0 }),
  });
  const withCharges = buildWhisper({
    itemName: 'Arcane Barrier',
    order: sellOrder({ rank: 0, charges: 3, perTrade: 1, quantity: 3 }),
  });
  assert.equal(withCharges, plain);
  assert.doesNotMatch(plain, /\bx1\b/);
});

test('unsafe or unsupported values return null instead of inventing a message', () => {
  assert.equal(buildWhisper({
    itemName: 'Axi A5 Relic',
    order: sellOrder({ subtype: 'unknown_refinement' }),
  }), null);
  assert.equal(buildWhisper({ itemName: '   ', order: sellOrder() }), null);
  assert.equal(buildWhisper({ appName: '   ', itemName: 'Rhino Prime Set', order: sellOrder() }), null);
  for (const ingameName of ['Seller Name', 'Seller"Name', 'Seller\nName', 'Seller\tName']) {
    assert.equal(buildWhisper({
      itemName: 'Rhino Prime Set',
      order: sellOrder({ user: { ingameName } }),
    }), null, JSON.stringify(ingameName));
  }
  assert.equal(buildWhisper({
    itemName: 'Rhino Prime Set',
    order: { type: 'sell', platinum: 0, quantity: 1, user: SELLER },
  }), null);
  assert.equal(buildWhisper({
    itemName: 'Arcane Barrier',
    order: sellOrder({ platinum: 24, quantity: 5, perTrade: 6 }),
  }), null);
});

test('subtype labels are localized and unknown keys stay null', () => {
  assert.equal(subtypeLabel('intact', 'en'), 'Intact');
  assert.equal(subtypeLabel('intact', 'zh'), '完整');
  assert.equal(subtypeLabel('radiant', 'zh-hans'), '光辉');
  assert.equal(subtypeLabel('not-a-subtype', 'zh'), null);
});

test('both languages are produced from the same order', () => {
  const whispers = buildWhispers({
    itemNameEn: 'Axi A5 Relic',
    itemNameZh: 'Axi A5 遗物',
    order: sellOrder({ subtype: 'intact', platinum: 7 }),
  });
  assert.equal(whispers.en, '/w SellerName Hi! I want to buy: "Intact Axi A5 Relic" for 7 platinum. (warframe.market via Warframe Nexus)');
  assert.equal(whispers.zhHans, '/w SellerName 你好! 我想以7白金购买: "Axi A5 遗物完整 "。(warframe.market via Warframe Nexus)');
});
