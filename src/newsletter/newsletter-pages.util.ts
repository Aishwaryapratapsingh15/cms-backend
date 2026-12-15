import { escapeHtml } from './campaign-template.util';

// Small self-contained pages the API itself can serve for the links in emails
// (confirm / unsubscribe). They exist so those links work even when the public
// website is not deployed yet, or when PUBLIC_SITE_URL points at the API; the
// website's own pages (cms-web) remain the preferred place.
//
// Like those pages they never act on a plain GET: link scanners and mail
// previews open every URL in a message, so the action is a deliberate button
// press (a POST).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isToken(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(title)}</title>
<style>
  body { margin:0; font-family: Arial, Helvetica, sans-serif; background:#f4f4f5; color:#18181b; }
  main { max-width:440px; margin:12vh auto; padding:32px; background:#fff; border:1px solid #e4e4e7; border-radius:10px; text-align:center; }
  h1 { font-size:20px; margin:0 0 12px; }
  p { font-size:14px; line-height:1.6; color:#52525b; margin:0 0 8px; }
  button { margin-top:20px; padding:10px 22px; font-size:14px; font-weight:bold; color:#fff; background:#18181b; border:0; border-radius:6px; cursor:pointer; }
</style>
</head>
<body>
<main>
<h1>${escapeHtml(title)}</h1>
${body}
</main>
</body>
</html>`;
}

function prompt(opts: {
  title: string;
  text: string;
  action: string;
  button: string;
  token: string;
}): string {
  return page(
    opts.title,
    `<p>${escapeHtml(opts.text)}</p>
<form method="post" action="${escapeHtml(opts.action)}">
<input type="hidden" name="token" value="${escapeHtml(opts.token)}">
<button type="submit">${escapeHtml(opts.button)}</button>
</form>`,
  );
}

export const pages = {
  // `action` is relative, so it resolves under whatever prefix and proxy path
  // the page was served from.
  confirmPrompt: (token: string) =>
    prompt({
      title: 'Confirm your subscription',
      text: 'Click below to start receiving our newsletter.',
      action: 'confirm-form',
      button: 'Confirm subscription',
      token,
    }),
  unsubscribePrompt: (token: string) =>
    prompt({
      title: 'Unsubscribe from the newsletter?',
      text: 'You will stop receiving emails from us.',
      action: 'unsubscribe-form',
      button: 'Yes, unsubscribe me',
      token,
    }),
  confirmed: () =>
    page(
      "You're subscribed",
      '<p>Thanks for confirming. You will now receive our newsletter.</p>',
    ),
  unsubscribed: () =>
    page(
      "You're unsubscribed",
      "<p>You won't receive our newsletter any more.</p>",
    ),
  invalid: () =>
    page(
      "This link isn't valid",
      '<p>The link is incomplete, or no longer matches a subscription. Open the link from the most recent email we sent you.</p>',
    ),
  error: () =>
    page(
      'Something went wrong',
      '<p>We could not complete that just now. Your link is still valid: please open it again and retry in a minute.</p>',
    ),
};
