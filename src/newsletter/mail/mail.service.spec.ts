import { ConfigService } from '@nestjs/config';
import {
  MailService,
  PermanentMailError,
  SystemicMailError,
} from './mail.service';

const sendMail = jest.fn();
const createTransport = jest.fn().mockReturnValue({ sendMail });
jest.mock('nodemailer', () => ({
  createTransport: (options: unknown): unknown => createTransport(options),
}));

function build(env: Record<string, unknown>) {
  const config = { get: (key: string) => env[key] } as unknown as ConfigService;
  return new MailService(config);
}

describe('MailService', () => {
  beforeEach(() => {
    sendMail.mockReset();
    createTransport.mockClear();
  });

  it('is not configured without SMTP_HOST and MAIL_FROM', () => {
    expect(build({}).isConfigured()).toBe(false);
    expect(build({ SMTP_HOST: 'smtp.test' }).isConfigured()).toBe(false);
    expect(
      build({ SMTP_HOST: 'smtp.test', MAIL_FROM: 'a@b.test' }).isConfigured(),
    ).toBe(true);
  });

  it('accepts the LMS names: SMTP_FROM, then SMTP_USER, in place of MAIL_FROM', () => {
    expect(
      build({ SMTP_HOST: 'h', SMTP_FROM: 'EICE <news@b.test>' }).isConfigured(),
    ).toBe(true);
    expect(
      build({ SMTP_HOST: 'h', SMTP_USER: 'u@b.test' }).isConfigured(),
    ).toBe(true);
    expect(
      build({ SMTP_HOST: 'h', MAIL_FROM: '', SMTP_FROM: '  ' }).isConfigured(),
    ).toBe(false);
  });

  it('sends from MAIL_FROM when set, otherwise SMTP_FROM', async () => {
    sendMail.mockResolvedValue({});
    const mail = { to: 'x@y.test', subject: 's', html: 'h', text: 't' };

    await build({
      SMTP_HOST: 'h',
      MAIL_FROM: 'a@b.test',
      SMTP_FROM: 'c@d.test',
    }).send(mail);
    await build({ SMTP_HOST: 'h', MAIL_FROM: '', SMTP_FROM: 'c@d.test' }).send(
      mail,
    );

    expect(sendMail.mock.calls[0][0].from).toBe('a@b.test');
    expect(sendMail.mock.calls[1][0].from).toBe('c@d.test');
  });

  it('does not build a transport until something is sent', () => {
    build({ SMTP_HOST: 'smtp.test', MAIL_FROM: 'a@b.test' });
    expect(createTransport).not.toHaveBeenCalled();
  });

  it('builds the transport once and reuses it', async () => {
    sendMail.mockResolvedValue({});
    const service = build({ SMTP_HOST: 'smtp.test', MAIL_FROM: 'a@b.test' });
    const mail = { to: 'x@y.test', subject: 's', html: 'h', text: 't' };

    await service.send(mail);
    await service.send(mail);

    expect(createTransport).toHaveBeenCalledTimes(1);
  });

  it.each([
    [465, undefined, true],
    [587, undefined, false],
    [587, 'true', true],
    [465, 'false', false],
  ])(
    'port %s with SMTP_SECURE=%s -> secure=%s',
    async (port, secure, expected) => {
      sendMail.mockResolvedValue({});
      const service = build({
        SMTP_HOST: 'smtp.test',
        MAIL_FROM: 'a@b.test',
        SMTP_PORT: port,
        SMTP_SECURE: secure,
      });

      await service.send({
        to: 'x@y.test',
        subject: 's',
        html: 'h',
        text: 't',
      });

      expect(createTransport).toHaveBeenCalledWith(
        expect.objectContaining({ secure: expected }),
      );
    },
  );

  it('only sends auth when both user and password are set', async () => {
    sendMail.mockResolvedValue({});
    await build({ SMTP_HOST: 'h', MAIL_FROM: 'a@b.test' }).send({
      to: 'x@y.test',
      subject: 's',
      html: 'h',
      text: 't',
    });

    expect(createTransport.mock.calls[0][0]).not.toHaveProperty('auth');
  });

  it('turns a 5xx SMTP reply into a PermanentMailError', async () => {
    sendMail.mockRejectedValue(
      Object.assign(new Error('550 mailbox unavailable'), {
        responseCode: 550,
      }),
    );
    const service = build({ SMTP_HOST: 'h', MAIL_FROM: 'a@b.test' });

    await expect(
      service.send({ to: 'x@y.test', subject: 's', html: 'h', text: 't' }),
    ).rejects.toBeInstanceOf(PermanentMailError);
  });

  it('leaves 4xx replies and network errors retryable', async () => {
    const service = build({ SMTP_HOST: 'h', MAIL_FROM: 'a@b.test' });
    const mail = { to: 'x@y.test', subject: 's', html: 'h', text: 't' };

    sendMail.mockRejectedValueOnce(
      Object.assign(new Error('450 try later'), { responseCode: 450 }),
    );
    await expect(service.send(mail)).rejects.not.toBeInstanceOf(
      PermanentMailError,
    );

    sendMail.mockRejectedValueOnce(new Error('ETIMEDOUT'));
    await expect(service.send(mail)).rejects.not.toBeInstanceOf(
      PermanentMailError,
    );
  });

  describe('error classification', () => {
    const failWith = async (error: Record<string, unknown>) => {
      sendMail.mockRejectedValue(Object.assign(new Error('boom'), error));
      return build({ SMTP_HOST: 'h', MAIL_FROM: 'a@b.test' })
        .send({ to: 'x@y.test', subject: 's', html: 'h', text: 't' })
        .catch((e: Error) => e);
    };

    it('treats login and connection problems as systemic, not as the recipient failing', async () => {
      for (const error of [
        { code: 'EAUTH', responseCode: 535 },
        { responseCode: 535 },
        { responseCode: 530 },
        { responseCode: 421 },
        { code: 'ECONNECTION' },
        { code: 'ETIMEDOUT' },
        { code: 'ENOTFOUND' },
        { code: 'ECONNREFUSED' },
      ]) {
        expect(await failWith(error)).toBeInstanceOf(SystemicMailError);
      }
    });

    it('treats a recipient-level 5xx as permanent and a plain 4xx as retryable', async () => {
      expect(await failWith({ responseCode: 550 })).toBeInstanceOf(
        PermanentMailError,
      );
      const transient = await failWith({ responseCode: 451 });
      expect(transient).not.toBeInstanceOf(PermanentMailError);
      expect(transient).not.toBeInstanceOf(SystemicMailError);
    });
  });

  it('sets explicit SMTP timeouts so a hung server cannot stall the send loop', async () => {
    sendMail.mockResolvedValue({});
    await build({ SMTP_HOST: 'h', MAIL_FROM: 'a@b.test' }).send({
      to: 'x@y.test',
      subject: 's',
      html: 'h',
      text: 't',
    });

    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        connectionTimeout: expect.any(Number),
        greetingTimeout: expect.any(Number),
        socketTimeout: expect.any(Number),
      }),
    );
  });
});
