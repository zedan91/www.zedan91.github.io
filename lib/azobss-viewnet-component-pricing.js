'use strict';

const componentCategories = new Set([
  'CPU Intel', 'CPU AMD', 'RAM desktop', 'RAM laptop', 'Sound card', 'Optical drive',
  'CPU cooler', 'AIO cooling', 'Casing', 'Fan', 'SSD SATA', 'SSD NVMe', 'SSD external',
  'HDD internal', 'HDD external 2.5', 'HDD external 3.5', 'Power supply',
  'Motherboard Intel', 'Motherboard AMD', 'GPU', 'GPU workstation'
]);

const isViewnetComponent = category => componentCategories.has(category);

function viewnetReferencePrice(cost, sourceDate, previousPolicyPrice) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sourceDate || '') ||
      sourceDate < '2026-11-20' || !Number.isFinite(cost) || cost <= 0) {
    return previousPolicyPrice;
  }

  const costSen = Math.round(cost * 100);
  const firstThousand = Math.min(costSen, 100_000);
  const remaining = costSen - firstThousand;
  const targetSen = Math.max(2000, Math.ceil((firstThousand * 12 + remaining * 8) / 100));
  const requiredSen = costSen + targetSen;

  // Reserve the greater of CHIP's posted local credit card fee or FPX B2B fee.
  const cardSteps = requiredSen * 100 / (98 * 200);
  const fpxSteps = (requiredSen + 200) / 200;
  const minimumEvenPrice = Math.ceil(Math.max(cardSteps, fpxSteps)) * 2;
  const priceEndingInEight = Math.ceil((minimumEvenPrice - 8) / 10) * 10 + 8;
  return priceEndingInEight - minimumEvenPrice <= 2 ? priceEndingInEight : minimumEvenPrice;
}

module.exports = { isViewnetComponent, viewnetReferencePrice };
