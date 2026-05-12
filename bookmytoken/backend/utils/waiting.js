const MINUTES_PER_TOKEN = 15;

const normalizeNumber = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const getEstimatedWaitMinutes = (tokenNumber, activeTokenNumber = 0) => {
  const currentToken = normalizeNumber(tokenNumber);
  const activeToken = normalizeNumber(activeTokenNumber);
  const queuePosition = currentToken - activeToken - 1;

  if (queuePosition <= 0) {
    return 0;
  }

  return queuePosition * MINUTES_PER_TOKEN;
};

const getWaitFromTokenOnly = (tokenNumber) => {
  const currentToken = normalizeNumber(tokenNumber);

  if (currentToken <= 1) {
    return 0;
  }

  return (currentToken - 1) * MINUTES_PER_TOKEN;
};

module.exports = {
  MINUTES_PER_TOKEN,
  getEstimatedWaitMinutes,
  getWaitFromTokenOnly,
};
