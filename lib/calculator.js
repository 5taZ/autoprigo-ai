/**
 * Точный расчёт стоимости пригона и растаможки авто в Республику Беларусь
 * - ЕТТ ЕАЭС для физлиц (до 3 лет, 3–5 лет, старше 5 лет)
 * - Указ Президента РБ №140 (−50% только на таможенную пошлину)
 * - Утильсбор для физлиц (Постановление №195: 624.92 / 1282.02 BYN)
 * - Таможенный сбор за оформление: 120 BYN
 * - СВХ и услуги декларанта в Минске: ~800 BYN
 * - Электромобили (BEV): пошлина 15%, НДС 0% до 5 лет (до конца 2028), 20% старше 5 лет
 * - Живые официальные курсы НБРБ + честное отображение в выбранной валюте (USD или EUR)
 */

function calculateDutyIceEur(priceEur, engineCc, ageGroup) {
  const cc = Math.max(500, Number(engineCc) || 1500);

  if (ageGroup === 'under3') {
    let pct = 0.48;
    let minPerCc = 3.5;
    if (priceEur <= 8500) {
      pct = 0.54;
      minPerCc = 2.5;
    } else if (priceEur <= 16700) {
      pct = 0.48;
      minPerCc = 3.5;
    } else if (priceEur <= 42300) {
      pct = 0.48;
      minPerCc = 5.5;
    } else if (priceEur <= 84500) {
      pct = 0.48;
      minPerCc = 7.5;
    } else if (priceEur <= 169000) {
      pct = 0.48;
      minPerCc = 15.0;
    } else {
      pct = 0.48;
      minPerCc = 20.0;
    }
    const byPct = priceEur * pct;
    const byCc = cc * minPerCc;
    return {
      dutyEur: Math.max(byPct, byCc),
      ruleLabel:
        byPct >= byCc
          ? `${Math.round(pct * 100)}% от стоимости (до 3 лет)`
          : `${minPerCc} €/см³ × ${cc} см³ (мин. ставка до 3 лет)`
    };
  }

  if (ageGroup === '3to5') {
    let rate = 1.5;
    if (cc <= 1000) rate = 1.5;
    else if (cc <= 1500) rate = 1.7;
    else if (cc <= 1800) rate = 2.5;
    else if (cc <= 2300) rate = 2.7;
    else if (cc <= 3000) rate = 3.0;
    else rate = 3.6;

    return {
      dutyEur: cc * rate,
      ruleLabel: `${rate} €/см³ × ${cc} см³ (3–5 лет)`
    };
  }

  let rate = 3.0;
  if (cc <= 1000) rate = 3.0;
  else if (cc <= 1500) rate = 3.2;
  else if (cc <= 1800) rate = 3.5;
  else if (cc <= 2300) rate = 4.8;
  else if (cc <= 3000) rate = 5.0;
  else rate = 5.7;

  return {
    dutyEur: cc * rate,
    ruleLabel: `${rate} €/см³ × ${cc} см³ (старше 5 лет)`
  };
}

/**
 * Реалистичный сбор Copart / IAAI или экспортного оформления ЕС/Китая/Кореи
 */
function estimateAuctionOrExportFeeUsd(region, priceUsd, eurToUsd) {
  if (region === 'usa') {
    // Copart/IAAI: Buyer Fee + Virtual Bid (~$120) + Gate ($95) + Env ($15) + Title ($20)
    const fixedExtras = 250;
    let buyerFee = 600;
    if (priceUsd <= 3000) buyerFee = 425;
    else if (priceUsd <= 5000) buyerFee = 575;
    else if (priceUsd <= 8000) buyerFee = 700;
    else if (priceUsd <= 12000) buyerFee = 825;
    else if (priceUsd <= 15000) buyerFee = 900;
    else buyerFee = Math.min(1450, Math.round(priceUsd * 0.06));
    return Math.round(buyerFee + fixedExtras);
  }
  if (region === 'europe') {
    return Math.round(400 * eurToUsd); // ~€400 экспортная декларация, транзиты, оформление
  }
  if (region === 'china') {
    return 600; // экспортные документы и внутренняя логистика по Китаю
  }
  if (region === 'korea') {
    return 550; // экспортное оформление в Корее
  }
  return 450;
}

function calculateImport(params, brandConfig, rates) {
  const region = ['usa', 'europe', 'china', 'korea'].includes(params.region)
    ? params.region
    : 'europe';
  const engineType = ['ice', 'hybrid', 'electric'].includes(params.engineType)
    ? params.engineType
    : 'ice';
  const ageGroup = ['under3', '3to5', 'over5'].includes(params.ageGroup)
    ? params.ageGroup
    : '3to5';
  const useDecree140 = Boolean(params.useDecree140);

  const rawPrice = Math.max(1000, Math.min(300000, Number(params.price) || 12500));
  const currency = params.currency === 'EUR' ? 'EUR' : 'USD';
  const engineCc =
    engineType === 'electric'
      ? 0
      : Math.max(600, Math.min(6500, Number(params.engineCc) || 1500));

  const USD_TO_BYN = Number(rates.USD_TO_BYN) || 3.0367;
  const EUR_TO_BYN = Number(rates.EUR_TO_BYN) || 3.2811;
  const EUR_TO_USD = Number(rates.EUR_TO_USD) || EUR_TO_BYN / USD_TO_BYN;

  const priceUsd = currency === 'EUR' ? rawPrice * EUR_TO_USD : rawPrice;
  const priceEur = currency === 'EUR' ? rawPrice : rawPrice / EUR_TO_USD;

  // 1. Таможенная пошлина (+ НДС для электро старше 5 лет)
  let baseDutyEur = 0;
  let vatEur = 0;
  let dutyRuleLabel = '';

  if (engineType === 'electric') {
    baseDutyEur = priceEur * 0.15;
    if (ageGroup === 'over5') {
      vatEur = (priceEur + baseDutyEur) * 0.2;
      dutyRuleLabel = 'Электро >5 лет: пошлина 15% + НДС 20%';
    } else {
      dutyRuleLabel = 'Электро до 5 лет: пошлина 15%, НДС 0% (льгота РБ до 2028)';
    }
  } else {
    const res = calculateDutyIceEur(priceEur, engineCc, ageGroup);
    baseDutyEur = res.dutyEur;
    dutyRuleLabel =
      engineType === 'hybrid'
        ? `Гибрид (как ДВС): ${res.ruleLabel}`
        : res.ruleLabel;
  }

  // Льгота по Указу №140 — 50% скидка ТОЛЬКО на таможенную пошлину
  const decree140SavingsEur = useDecree140 ? baseDutyEur * 0.5 : 0;
  const finalDutyEur = baseDutyEur - decree140SavingsEur;

  const finalDutyUsd = finalDutyEur * EUR_TO_USD;
  const vatUsd = vatEur * EUR_TO_USD;
  const decree140SavingsUsd = decree140SavingsEur * EUR_TO_USD;

  // 2. Утильсбор (Постановление Совмина №195 для физлиц)
  const recyclingFeeByn = ageGroup === 'under3' ? 624.92 : 1282.02;
  const recyclingFeeUsd = recyclingFeeByn / USD_TO_BYN;

  // 3. Таможенный сбор за оформление (120 BYN)
  const customsClearanceByn = 120;
  const customsClearanceUsd = customsClearanceByn / USD_TO_BYN;

  // 4. СВХ + услуги таможенного декларанта в Минске (~800 BYN)
  const brokerAndSvhByn = Number(brandConfig.brokerAndSvhByn) || 800;
  const brokerAndSvhUsd = brokerAndSvhByn / USD_TO_BYN;

  // 5. Логистика, аукцион/экспорт, комиссия компании
  const auctionFeeUsd = estimateAuctionOrExportFeeUsd(region, priceUsd, EUR_TO_USD);
  const deliveryUsd =
    (brandConfig.deliveryUsd && brandConfig.deliveryUsd[region]) || 1600;
  const commissionUsd = Number(brandConfig.commissionUsd) || 600;

  const totalCustomsUsd =
    finalDutyUsd + vatUsd + recyclingFeeUsd + customsClearanceUsd;
  const totalLogisticsAndServiceUsd =
    auctionFeeUsd + deliveryUsd + brokerAndSvhUsd + commissionUsd;
  const totalUsd = priceUsd + totalCustomsUsd + totalLogisticsAndServiceUsd;
  const totalEur = totalUsd / EUR_TO_USD;
  const totalByn = totalUsd * USD_TO_BYN;

  // Удобный конвертер для отображения всей сметы в выбранной валюте (USD или EUR)
  const toDisplay = (usdVal) =>
    Math.round(currency === 'EUR' ? usdVal / EUR_TO_USD : usdVal);

  const regionNames = {
    usa: 'США (Copart / IAAI)',
    europe: 'Европа (ЕС)',
    china: 'Китай',
    korea: 'Южная Корея'
  };

  const ageLabels = {
    under3: 'До 3 лет',
    '3to5': 'От 3 до 5 лет',
    over5: 'Старше 5 лет'
  };

  const engineLabels = {
    ice: `ДВС (${engineCc} см³)`,
    hybrid: `Гибрид (${engineCc} см³)`,
    electric: 'Электромобиль (BEV)'
  };

  const dispCarPrice = Math.round(rawPrice);
  const dispAuctionFee = toDisplay(auctionFeeUsd);
  const dispDelivery = toDisplay(deliveryUsd);
  const dispBaseDuty =
    currency === 'EUR' ? Math.round(baseDutyEur) : Math.round(baseDutyEur * EUR_TO_USD);
  const dispDecreeSavings = useDecree140 ? Math.round(dispBaseDuty * 0.5) : 0;
  const dispFinalDuty = dispBaseDuty - dispDecreeSavings;
  const dispVat = currency === 'EUR' ? Math.round(vatEur) : Math.round(vatUsd);
  const dispSmallFees = toDisplay(recyclingFeeUsd + customsClearanceUsd);
  const dispBrokerAndSvh = toDisplay(brokerAndSvhUsd);
  const dispCommission = toDisplay(commissionUsd);
  const dispTotal =
    dispCarPrice +
    dispAuctionFee +
    dispDelivery +
    dispFinalDuty +
    dispVat +
    dispSmallFees +
    dispBrokerAndSvh +
    dispCommission;

  return {
    input: {
      region,
      regionName: regionNames[region],
      engineType,
      engineLabel: engineLabels[engineType],
      engineCc,
      ageGroup,
      ageLabel: ageLabels[ageGroup],
      rawPrice,
      currency,
      useDecree140
    },
    display: {
      currency,
      symbol: currency === 'EUR' ? '€' : '$',
      carPrice: dispCarPrice,
      auctionFee: dispAuctionFee,
      delivery: dispDelivery,
      finalDuty: dispFinalDuty,
      vat: dispVat,
      decree140Savings: dispDecreeSavings,
      smallFees: dispSmallFees,
      brokerAndSvh: dispBrokerAndSvh,
      commission: dispCommission,
      total: dispTotal
    },
    breakdown: {
      carPriceUsd: Math.round(priceUsd),
      auctionFeeUsd: Math.round(auctionFeeUsd),
      deliveryUsd: Math.round(deliveryUsd),
      baseDutyUsd: Math.round(baseDutyEur * EUR_TO_USD),
      decree140SavingsUsd: Math.round(decree140SavingsUsd),
      finalDutyUsd: Math.round(finalDutyUsd),
      vatUsd: Math.round(vatUsd),
      recyclingFeeByn,
      recyclingFeeUsd: Math.round(recyclingFeeUsd),
      customsClearanceByn,
      customsClearanceUsd: Math.round(customsClearanceUsd),
      brokerAndSvhByn,
      brokerAndSvhUsd: Math.round(brokerAndSvhUsd),
      commissionUsd: Math.round(commissionUsd),
      totalCustomsUsd: Math.round(totalCustomsUsd),
      totalLogisticsAndServiceUsd: Math.round(totalLogisticsAndServiceUsd)
    },
    totals: {
      totalUsd: Math.round(totalUsd),
      totalByn: Math.round(totalByn),
      totalEur: Math.round(totalEur),
      deliveryTime:
        (brandConfig.deliveryTime && brandConfig.deliveryTime[region]) ||
        '3–6 недель',
      note:
        region === 'usa'
          ? 'Без учёта восстановительного ремонта (если лот с повреждениями)'
          : null
    },
    meta: {
      dutyRuleLabel,
      ratesUsed: rates
    }
  };
}

module.exports = { calculateImport };
