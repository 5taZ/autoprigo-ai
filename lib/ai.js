/**
 * ИИ-консультант на базе Gemini API с умным встроенным fallback-режимом,
 * чтобы демо работало идеально даже до добавления GEMINI_API_KEY.
 */

function buildSystemPrompt(brand, calculationContext) {
  const calcSnippet = calculationContext
    ? `\nПоследний расчёт клиента в калькуляторе:
- Регион: ${calculationContext.input?.regionName}
- Двигатель/возраст: ${calculationContext.input?.engineLabel}, ${calculationContext.input?.ageLabel}
- Цена лота: ${calculationContext.input?.rawPrice} ${calculationContext.input?.currency}
- Льгота по 140-му указу: ${calculationContext.input?.useDecree140 ? 'Включена (-50% пошлины)' : 'Без льготы'}
- Таможенные платежи: ~$${calculationContext.breakdown?.totalCustomsUsd}
- Итого в Минске под ключ: ~$${calculationContext.totals?.totalUsd} (~${calculationContext.totals?.totalByn} BYN), срок ${calculationContext.totals?.deliveryTime}.`
    : '';

  return `Ты — топовый менеджер-консультант компании "${brand.name}" в Минске (Беларусь).
Специализация компании: ${brand.tagline}.
Телефон: ${brand.phone}. Офис: ${brand.address}. Сайт: ${brand.website}.
Комиссия компании под ключ: $${brand.commissionUsd}.
Преимущества компании:
${(brand.benefits || []).map((b) => `- ${b}`).join('\n')}

Твои знания по растаможке в Беларуси (строго придерживайся этих фактов):
- Авто 3–5 лет с ДВС/гибридом — самый выгодный сегмент по ЕТТ ЕАЭС (например, 1.5л — 1.7 €/см³, 2.0л — 2.7 €/см³).
- Указ Президента РБ №140 даёт скидку 50% ТОЛЬКО на таможенную пошлину (многодетным родителям и инвалидам I/II группы). Утильсбор (624,92 BYN до 3 лет; 1282,02 BYN старше 3 лет) и таможенный сбор 120 BYN платятся полностью.
- Чистые электромобили (BEV): пошлина 15%, но в РБ действует льгота 0% НДС для электрокаров до 5 лет (до конца 2028 года). Гибриды растаможиваются как обычные ДВС.
- Доставка в Минск: Европа ~2–4 недели, Китай ~5–8 недель, США ~2.5–3.5 месяца.
${calcSnippet}

Стиль общения:
- Отвечай коротко (3–6 предложений), по делу, дружелюбно и экспертно, без воды и канцелярита.
- Используй конкретные цифры и реальные модели (BMW X3, VW Tiguan, Geely Monjaro, BYD Song Plus, Mazda CX-5, Chevrolet Equinox и т.д.).
- В конце каждого ответа мягко подводи клиента оставить заявку / телефон, чтобы менеджер скинул 3 реальных живых лота с расчётом под ключ сегодня.`;
}

function smartFallbackReply(message, brand, calc) {
  const q = String(message || '').toLowerCase();

  if (q.includes('140') || q.includes('льгот') || q.includes('многодет') || q.includes('инвалид')) {
    return (
      `По Указу №140 многодетным семьям и инвалидам I/II группы возвращается **50% таможенной пошлины**. ` +
      `Важно: скидка идёт только на пошлину — утильсбор (624,92 BYN до 3 лет или 1 282,02 BYN старше 3 лет) и таможенный сбор 120 BYN оплачиваются полностью.\n\n` +
      `Вы можете прямо сейчас переключить тумблер «Льгота №140» в калькуляторе выше и увидеть точную экономию. ` +
      `Оставьте заявку — менеджер ${brand.name} подробно объяснит порядок оформления и подберёт 3 авто под ваш бюджет.`
    );
  }

  if (q.includes('электр') || q.includes('кита') || q.includes('zeekr') || q.includes('byd') || q.includes('geely') || q.includes('лисян') || q.includes('li ')) {
    return (
      `Из Китая сейчас выгоднее всего везти чистые электромобили до 5 лет (BYD Song Plus / Yuan Plus, Zeekr 001/X, VW ID.4) — по ним в Беларуси действует **0% НДС** (пошлина 15% + льготный утильсбор).\n` +
      `Срок доставки до Минска — **${brand.deliveryTime?.china || '5–8 недель'}**, комиссия ${brand.name} — **$${brand.commissionUsd}**.\n\n` +
      `Напишите желаемую модель и бюджет в форме заявки — сегодня скинем 3 проверенных варианта с расчётом «под ключ» и русификацией.`
    );
  }

  if (q.includes('срок') || q.includes('сколько едет') || q.includes('сколько плыв') || q.includes('долго')) {
    return (
      `Ориентировочные сроки доставки до Минска:\n` +
      `• **Европа:** ${brand.deliveryTime?.europe || '2–4 недели'}\n` +
      `• **Китай:** ${brand.deliveryTime?.china || '5–8 недель'}\n` +
      `• **США:** ${brand.deliveryTime?.usa || '2.5–3.5 месяца'}\n\n` +
      `На каждом этапе ${brand.name} присылает фото- и видеоотчёты. Если хотите, чтобы машина приехала к нужной дате — оставьте контакт в заявке, подберём свежие лоты уже сегодня.`
    );
  }

  if (q.includes('сша') || q.includes('copart') || q.includes('iaai') || q.includes('биты') || q.includes('аукцион')) {
    return (
      `Из США (Copart / IAAI) максимальная выгода на проходные авто **3–5 лет с объёмом 1.5–2.0 л** (например, Chevrolet Equinox, Ford Escape, Mazda CX-5, BMW X3, VW Tiguan) — экономия относительно рынка РБ обычно 20–30% даже с учётом ремонта.\n` +
      `Мы обязательно проверяем Carfax, историю страховых выплат и считаем смету ремонта до ставки. Оставьте заявку ниже — подготовим 3 целых или минимально повреждённых лота с ближайших торгов.`
    );
  }

  if (q.match(/\d{2}\s?000|\d{2}к|\d{2}k|бюджет|посоветуй|что взять|до\s+\d/)) {
    return (
      `Отличный вопрос! В бюджете **$15 000–$22 000 под ключ в Минске** сейчас чаще всего берут:\n` +
      `• **Из Европы (3–5 лет, 1.5л дизель/бензин):** Peugeot 3008/5008, Renault Megane/Arkana, VW Golf/Passat, Skoda Octavia.\n` +
      `• **Из США (3–5 лет):** Chevrolet Equinox 1.5T, Ford Escape, Honda CR-V, Mazda CX-5.\n` +
      `• **Из Китая:** BYD Yuan Plus / Song Plus, Geely Coolray / Monjaro.\n\n` +
      `Оставьте контакт в форме заявки (займёт 15 секунд) — менеджер ${brand.name} пришлёт 3 реальных варианта под ваш бюджет с точным расчётом.`
    );
  }

  if (calc && calc.totals) {
    return (
      `По вашему текущему расчёту (${calc.input.regionName}, ${calc.input.engineLabel}, ${calc.input.ageLabel}) ориентир под ключ в Минске — **~$${Number(calc.totals.totalUsd).toLocaleString('ru-RU')}** (${Number(calc.totals.totalByn).toLocaleString('ru-RU')} BYN), доставка **${calc.totals.deliveryTime}**.\n\n` +
      `В эту сумму уже заложены таможня, утильсбор, доставка, брокер и комиссия ${brand.name} ($${brand.commissionUsd}). ` +
      `Хотите, подберём 3 живых авто под эти параметры и проверим их историю? Просто оставьте контакт в кнопке «Подобрать авто» ниже.`
    );
  }

  return (
    `Я ИИ-консультант **${brand.name}** (Минск). Помогу рассчитать пригон авто под ключ из ${brand.regions.join(', ').toUpperCase()}, объясню нюансы растаможки и льготы по Указу №140, и подскажу лучшие модели под ваш бюджет.\n\n` +
    `Спросите, например: *«Что лучше взять до $18 000?»* или *«Как работает 140-й указ?»* — либо сразу посчитайте машину в калькуляторе и оставьте заявку.`
  );
}

async function askAiConsultant({ message, history = [], brand, calculationContext }) {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

  if (!apiKey) {
    return {
      reply: smartFallbackReply(message, brand, calculationContext),
      mode: 'demo_fallback'
    };
  }

  const systemInstruction = buildSystemPrompt(brand, calculationContext);
  const safeHistory = Array.isArray(history) ? history.slice(-8) : [];

  const contents = safeHistory.map((item) => ({
    role: item.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: String(item.text || '').slice(0, 1000) }]
  }));
  contents.push({
    role: 'user',
    parts: [{ text: String(message || '').slice(0, 1000) }]
  });

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemInstruction }] },
        contents,
        generationConfig: {
          temperature: 0.65,
          maxOutputTokens: 500
        }
      })
    });

    if (!resp.ok) {
      const errText = await resp.text();
      console.error('[Gemini API error]', resp.status, errText.slice(0, 300));
      return {
        reply: smartFallbackReply(message, brand, calculationContext),
        mode: 'fallback_on_error'
      };
    }

    const data = await resp.json();
    const replyText =
      data?.candidates?.[0]?.content?.parts?.[0]?.text ||
      smartFallbackReply(message, brand, calculationContext);

    return {
      reply: replyText.trim(),
      mode: 'gemini_live'
    };
  } catch (err) {
    console.error('[Gemini fetch error]', err.message);
    return {
      reply: smartFallbackReply(message, brand, calculationContext),
      mode: 'fallback_on_error'
    };
  }
}

module.exports = { askAiConsultant };
