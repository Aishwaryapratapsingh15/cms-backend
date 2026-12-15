import { NotFoundException } from '@nestjs/common';
import { NewsletterPagesController } from './newsletter-pages.controller';

const TOKEN = '3f2b8c1e-9d4a-4e6b-8a17-0c5d2e9f4b60';

function response() {
  const res = {
    status: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    send: jest.fn().mockReturnThis(),
  };
  return res;
}

describe('NewsletterPagesController', () => {
  let newsletter: { confirm: jest.Mock; unsubscribe: jest.Mock };
  let controller: NewsletterPagesController;

  beforeEach(() => {
    newsletter = {
      confirm: jest.fn().mockResolvedValue(undefined),
      unsubscribe: jest.fn().mockResolvedValue(undefined),
    };
    controller = new NewsletterPagesController(newsletter as never);
  });

  it('GET shows a prompt and does NOT act (scanners open every link)', () => {
    const res = response();
    controller.unsubscribePage(TOKEN, res as never);
    controller.confirmPage(TOKEN, res as never);

    expect(newsletter.unsubscribe).not.toHaveBeenCalled();
    expect(newsletter.confirm).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.send.mock.calls[0][0]).toContain('Yes, unsubscribe me');
    expect(res.send.mock.calls[1][0]).toContain('Confirm subscription');
  });

  it('GET with a missing or malformed token is a 400 invalid-link page', () => {
    const res = response();
    controller.unsubscribePage(undefined, res as never);
    controller.confirmPage('nope', res as never);

    expect(res.status).toHaveBeenNthCalledWith(1, 400);
    expect(res.status).toHaveBeenNthCalledWith(2, 400);
    expect(res.send.mock.calls[0][0]).toContain("isn't valid");
  });

  it('answers as no-store HTML that does not leak the token via Referer', () => {
    const res = response();
    controller.unsubscribePage(TOKEN, res as never);

    expect(res.set).toHaveBeenCalledWith(
      expect.objectContaining({
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      }),
    );
  });

  it('POST performs the action and shows the success page', async () => {
    const res = response();
    await controller.unsubscribeForm({ token: TOKEN }, res as never);
    await controller.confirmForm({ token: TOKEN }, res as never);

    expect(newsletter.unsubscribe).toHaveBeenCalledWith(TOKEN);
    expect(newsletter.confirm).toHaveBeenCalledWith(TOKEN);
    expect(res.send.mock.calls[0][0]).toContain("You're unsubscribed");
    expect(res.send.mock.calls[1][0]).toContain("You're subscribed");
  });

  it('POST with an unknown token is a 404 invalid-link page, other failures a friendly 500', async () => {
    const res = response();
    newsletter.unsubscribe.mockRejectedValueOnce(new NotFoundException());
    await controller.unsubscribeForm({ token: TOKEN }, res as never);
    newsletter.unsubscribe.mockRejectedValueOnce(new Error('db down'));
    await controller.unsubscribeForm({ token: TOKEN }, res as never);

    expect(res.status).toHaveBeenNthCalledWith(1, 404);
    expect(res.send.mock.calls[0][0]).toContain("isn't valid");
    expect(res.status).toHaveBeenNthCalledWith(2, 500);
    expect(res.send.mock.calls[1][0]).toContain('Something went wrong');
  });
});
