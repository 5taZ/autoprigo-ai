/**
 * ИИ-консультант на базе Gemini API с естественным человеческим fallback-режимом
 * и учётом канала (web vs telegram), чтобы ответы всегда были к месту.
 */

function buildSystemPrompt(brand, calculationContext, channel = 'web') {
  const calcSnippet = calculationContext
    ? `\nПоследний расчёт клиента:
- Регион: ${calculationContext.input?.regionName}
- Двигатель и возраст: ${calculationContext.input?.engineLabel}, ${calculationContext.input?.ageLabel}
- Цена лота: ${calculationContext.input?.rawPrice} ${calculationContext.input?.currency}
- Льгота по Указу №140: ${calculationContext.input?.useDecree140 ? 'Включена (-50% пошлины)' : 'Без льготы'}
- Итого под ключ в Минске: ~${calculationContext.display?.symbol || '$'}${calculationContext.display?.total || calculationContext.totals?.totalUsd} (~${calculationContext.totals?.totalByn} BYN), доставка ${calculationContext.totals?.deliveryTime}.`
    : '';

  const channelHint =
    channel === 'telegram'
      ? 'Ты общаешься с клиентом в Telegram-боте. Если упоминаешь калькулятор, говори «откройте калькулятор по кнопке ниже» (не пиши «выше на странице»).'
      : 'Ты общаешься с клиентом на сайте рядом с калькулятором.';

  return `Ты — опытный специалист по пригону авто из компании "${brand.name}" в Минске.
Направления: ${brand.tagline}.
Телефон: ${brand.phone}. Офис: ${brand.address}. Сайт: ${brand.website}.
Комиссия под ключ: $${brand.commissionUsd}.
${channelHint}

Факты по таможне Беларуси (придерживайся строго):
- Авто 3–5 лет с ДВС или гибридом — самый выгодный сегмент по ЕТТ ЕАЭС (1.5л — 1.7 €/см³, 2.0л — 2.7 €/см³).
- По Указу №140 многодетным семьям и инвалидам I/II группы возвращают 50% только от таможенной пошлины. Утильсбор (624,92 BYN до 3 лет; 1 282,02 BYN старше 3 лет) и таможенный сбор 120 BYN оплачиваются полностью.
- Чистые электромобили (BEV): пошлина 15%, но до конца 2028 года в РБ действует 0% НДС на электрокары до 5 лет. Гибриды считаются по объёму ДВС.
- Средние сроки до Минска: Европа 2–4 недели, Китай 5–8 недель, США 2.5–3.5 месяца.
${calcSnippet}

Как писать (живой человеческий стиль):
- Отвечай спокойно, коротко и по делу (3–5 предложений), как реальный менеджер из Минска в переписке.
- Никакого канцелярита, никаких «Отличный вопрос!», «Рад помочь!», длинных списков с тремя пунктами и восклицательных знаков в каждом предложении.
- Приводи реальные модели и понятные цифры. В конце спокойно предложи оставить контакт, чтобы скинуть 3 живых варианта под бюджет.`;
}

function smartFallbackReply(message, brand, calc, channel = 'web') {
  const q = String(message || '').toLowerCase();
  const calcHint =
    channel === 'telegram'
      ? 'Откройте калькулятор по кнопке ниже и включите переключатель «Указ №140» — сразу покажет экономию в евро, долларах и BYN.'
      : 'Включите переключатель «Указ №140» в калькуляторе — сразу увидите точную экономию по пошлине.';

  if (q.includes('140') || q.includes('льгот') || q.includes('многодет') || q.includes('инвалид') || q.includes('услов')) {
    return (
      `По Указу №140 многодетным семьям и инвалидам I и II группы возвращают 50% от таможенной пошлины.\n\n` +
      `Скидка работает только на саму пошлину. Утильсбор (624,92 BYN до 3 лет или 1 282,02 BYN старше 3 лет) и сбор за оформление 120 BYN платятся целиком.\n\n` +
      `${calcHint} Если нужно, менеджер ${brand.name} распишет порядок оформления и подберёт 3 живых варианта под ваш бюджет.`
    );
  }

  if (q.includes('электр') || q.includes('кита') || q.includes('zeekr') || q.includes('byd') || q.includes('geely') || q.includes('лисян') || q.includes('li ')) {
    return (
      `Из Китая сейчас чаще всего берут чистые электромобили до 5 лет — BYD Song Plus, Yuan Plus, Zeekr 001 или VW ID.4. По ним в Беларуси действует 0% НДС до конца 2028 года, платится только 15% пошлины и льготный утильсбор.\n\n` +
      `Доставка до Минска обычно занимает ${brand.deliveryTime?.china || '5–8 недель'}, комиссия ${brand.name} фиксирована ($${brand.commissionUsd}). Напишите желаемую модель и бюджет — скинем 3 проверенных варианта с расчётом под ключ.`
    );
  }

  if (q.includes('срок') || q.includes('сколько едет') || q.includes('сколько плыв') || q.includes('долго')) {
    return (
      `По срокам доставки до Минска сейчас так:\n` +
      `Европа — ${brand.deliveryTime?.europe || '2–4 недели'}.\n` +
      `Китай — ${brand.deliveryTime?.china || '5–8 недель'}.\n` +
      `США — ${brand.deliveryTime?.usa || '2.5–3.5 месяца'}.\n\n` +
      `На каждом этапе скидываем фото и видео с погрузки. Если машина нужна к конкретной дате, оставьте контакт — посмотрим свежие лоты уже сегодня.`
    );
  }

  if (q.includes('сша') || q.includes('copart') || q.includes('iaai') || q.includes('биты') || q.includes('аукцион')) {
    return (
      `С американских аукционов (Copart, IAAI) лучше всего заходят проходные машины 3–5 лет с мотором 1.5–2.0 л — Chevrolet Equinox, Ford Escape, Mazda CX-5, BMW X3. Даже с ремонтом обычно выходит на 20–30% дешевле минского рынка.\n\n` +
      `Перед ставкой обязательно пробиваем Carfax и прикидываем смету по запчастям, чтобы не было сюрпризов. Оставьте номер — подберём 3 лота с минимальными повреждениями с ближайших торгов.`
    );
  }

  if (q.match(/\d{2}\s?000|\d{2}к|\d{2}k|бюджет|посоветуй|что взять|до\s+\d/)) {
    return (
      `В бюджете $15 000–$22 000 под ключ в Минске сейчас хорошо заходят такие варианты:\n` +
      `Из Европы (3–5 лет, 1.5 л): VW Tiguan, Passat, Peugeot 3008, Skoda Octavia.\n` +
      `Из США (3–5 лет): Chevrolet Equinox 1.5T, Ford Escape, Mazda CX-5.\n` +
      `Из Китая: BYD Yuan Plus или Song Plus EV.\n\n` +
      `Если напишете, что важнее — кузов, привод или год, менеджер ${brand.name} пришлёт 3 реальных варианта с точной сметой.`
    );
  }

  if (calc && calc.totals) {
    const sym = calc.display?.symbol || '$';
    const totalShown = calc.display?.total || calc.totals.totalUsd;
    return (
      `По вашему расчёту (${calc.input.regionName}, ${calc.input.engineLabel}, ${calc.input.ageLabel}) под ключ в Минске выходит около ${sym}${Number(totalShown).toLocaleString('ru-RU')} (${Number(calc.totals.totalByn).toLocaleString('ru-RU')} BYN), по срокам ${calc.totals.deliveryTime}.\n\n` +
      `Сюда уже заложены таможня, утильсбор, доставка, СВХ и комиссия ${brand.name} ($${brand.commissionUsd}). Можем подобрать 3 живых автомобиля под этот бюджет и проверить их историю — просто оставьте контакт.`
    );
  }

  return (
    `Напишите, какую машину и в каком бюджете ищете — прикину цену под ключ в Минске с учётом таможни и доставки.\n\n` +
    `Можно спросить про конкретную модель, сроки или Указ №140, либо сразу открыть калькулятор.`
  );
}

async function askAiConsultant({ message, history = [], brand, calculationContext, channel = 'web' }) {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

  if (!apiKey) {
    return {
      reply: smartFallbackReply(message, brand, calculationContext, channel),
      mode: 'demo_fallback'
    };
  }

  const systemInstruction = buildSystemPrompt(brand, calculationContext, channel);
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
        reply: smartFallbackReply(message, brand, calculationContext, channel),
        mode: 'fallback_on_error'
      };
    }

    const data = await resp.json();
    const replyText =
      data?.candidates?.[0]?.content?.parts?.[0]?.text ||
      smartFallbackReply(message, brand, calculationContext, channel);

    return {
      reply: replyText.trim(),
      mode: 'gemini_live'
    };
  } catch (err) {
    console.error('[Gemini fetch error]', err.message);
    return {
      reply: smartFallbackReply(message, brand, calculationContext, channel),
      mode: 'fallback_on_error'
    };
  }
}

module.exports = { askAiConsultant };
