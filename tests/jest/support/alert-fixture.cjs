// Only the fetch boundary is replaced. The production delivery code run normally.
function configureAlerts() {
  return jest.replaceProperty(process, 'env', {
    ...process.env, DOCKETEER_EMAIL_ALERTS: 'true', ALERT_EMAIL_RECIPIENTS: 'test@example.invalid',
    MAILTRAP_TOKEN: require('node:crypto').randomUUID(), MAILTRAP_SENDER_EMAIL: 'from@example.invalid',
    MAILTRAP_SENDER_NAME: 'Fixture',
  });
}

module.exports = { configureAlerts };
