import { validate } from './env.validation';

const base = {
  DATABASE_URL: 'postgresql://x',
  JWT_SECRET: 's',
  JWT_EXPIRES_IN: '15m',
  REFRESH_TOKEN_EXPIRES_IN: '7d',
};

// .env.example ships these optional keys blank; copying it verbatim must boot.
describe('validate: blank optional newsletter settings', () => {
  it.each(['SMTP_PORT', 'SMTP_SECURE', 'MAIL_BATCH_SIZE'])(
    'treats a blank %s as unset',
    (key) => {
      expect(() => validate({ ...base, [key]: '' })).not.toThrow();
    },
  );

  it('still validates real values', () => {
    expect(() => validate({ ...base, SMTP_SECURE: 'maybe' })).toThrow(
      /SMTP_SECURE/,
    );
    expect(() => validate({ ...base, MAIL_BATCH_SIZE: '0' })).toThrow(
      /MAIL_BATCH_SIZE/,
    );
  });

  it('accepts the documented example values', () => {
    expect(() =>
      validate({
        ...base,
        SMTP_PORT: '587',
        SMTP_SECURE: 'false',
        MAIL_BATCH_SIZE: '100',
        SMTP_HOST: '',
        MAIL_FROM: '',
        API_PUBLIC_URL: '',
      }),
    ).not.toThrow();
  });
});
