/**
 * Живые официальные курсы Нацбанка РБ (api.nbrb.by)
 * Кэшируются на 6 часов с надёжным fallback на последние актуальные значения.
 */

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

let cachedRates = null;
let cachedAt = 0;

function fallbackRates(configRates = {}) {
  const usdToByn = Number(configRates.USD_TO_BYN) || 3.0367;
  const eurToByn = Number(configRates.EUR_TO_BYN) || 3.2811;
  return {
    USD_TO_BYN: usdToByn,
    EUR_TO_BYN: eurToByn,
    EUR_TO_USD: Number((eurToByn / usdToByn).toFixed(4)),
    source: 'fallback',
    dateLabel: configRates.UPDATED_LABEL || 'НБРБ'
  };
}

async function getLiveRates(configRates = {}) {
  const now = Date.now();
  if (cachedRates && now - cachedAt < CACHE_TTL_MS) {
    return cachedRates;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);

    const [usdResp, eurResp] = await Promise.all([
      fetch('https://api.nbrb.by/exrates/rates/431', { signal: controller.signal }),
      fetch('https://api.nbrb.by/exrates/rates/451', { signal: controller.signal })
    ]);
    clearTimeout(timer);

    if (!usdResp.ok || !eurResp.ok) {
      throw new Error('NBRB HTTP error');
    }

    const [usdData, eurData] = await Promise.all([usdResp.json(), eurResp.json()]);
    const usdToByn = Number(usdData.Cur_OfficialRate);
    const eurToByn = Number(eurData.Cur_OfficialRate);

    if (!usdToByn || !eurToByn) {
      throw new Error('Invalid NBRB payload');
    }

    const isoDate = String(usdData.Date || '').slice(0, 10);
    const formattedDate = isoDate
      ? isoDate.split('-').reverse().join('.')
      : 'сегодня';

    cachedRates = {
      USD_TO_BYN: usdToByn,
      EUR_TO_BYN: eurToByn,
      EUR_TO_USD: Number((eurToByn / usdToByn).toFixed(4)),
      source: 'nbrb_live',
      dateLabel: `НБРБ на ${formattedDate}`
    };
    cachedAt = now;
    return cachedRates;
  } catch (err) {
    console.warn('[NBRB rates fallback]', err.message);
    return cachedRates || fallbackRates(configRates);
  }
}

module.exports = { getLiveRates };
