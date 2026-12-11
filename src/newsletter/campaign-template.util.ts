import MarkdownIt from 'markdown-it';

// Substituted per recipient at send time so the body is rendered once per
// campaign, not once per subscriber.
export const UNSUBSCRIBE_URL_PLACEHOLDER = '{{UNSUBSCRIBE_URL}}';

// The output is mailed to the whole list, so it must be safe by construction:
// - html:false makes the parser escape any raw HTML typed into the markdown, so
//   only markdown constructs ever become tags (no <script>, no on* handlers);
// - validateLink below allows only http(s)/mailto URLs (markdown-it already
//   rejects javascript:, vbscript:, file: and most data: URLs on its own).
const markdown = new MarkdownIt({ html: false, linkify: true, breaks: false });

const SAFE_LINK = /^(https?:|mailto:)/i;
const defaultValidateLink = markdown.validateLink.bind(markdown) as (
  url: string,
) => boolean;
markdown.validateLink = (url: string) =>
  defaultValidateLink(url) && SAFE_LINK.test(url.trim());

// Remote images must be https (mail clients block/flag insecure content);
// anything else degrades to its alt text instead of an <img>.
const defaultImage = markdown.renderer.rules.image;
markdown.renderer.rules.image = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  const src = String(token.attrGet('src') ?? '');
  if (!/^https:/i.test(src)) {
    return escapeHtml(token.content);
  }
  return defaultImage
    ? defaultImage(tokens, idx, options, env, self)
    : self.renderToken(tokens, idx, options);
};

const defaultLinkOpen =
  markdown.renderer.rules.link_open ??
  ((tokens, idx, options, _env, self) =>
    self.renderToken(tokens, idx, options));
markdown.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  tokens[idx].attrSet('rel', 'noopener noreferrer');
  tokens[idx].attrSet('target', '_blank');
  return defaultLinkOpen(tokens, idx, options, env, self);
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function markdownToSafeHtml(source: string): string {
  return markdown.render(source);
}

// Plain-text alternative. Unlike stripMarkdown() (built for one-line SEO
// snippets) this keeps paragraph breaks and shows link targets.
export function markdownToPlainText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```\w*/g, '').trim())
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^>\s?/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface RenderedCampaign {
  html: string;
  text: string;
}

export interface RenderInput {
  subject: string;
  preheader?: string | null;
  content: string;
}

// The output still contains UNSUBSCRIBE_URL_PLACEHOLDER; call withUnsubscribeUrl().
export function renderCampaign(input: RenderInput): RenderedCampaign {
  const body = markdownToSafeHtml(input.content);
  const preheader = input.preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(input.preheader)}</div>`
    : '';

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(input.subject)}</title>
</head>
<body style="margin:0;padding:0;background:#f4f4f5;">
${preheader}
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f4f5;padding:24px 0;">
<tr><td align="center">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:8px;">
<tr><td style="padding:32px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.6;color:#18181b;">
${body}
</td></tr>
<tr><td style="padding:16px 32px 32px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#71717a;border-top:1px solid #e4e4e7;">
You are receiving this email because you subscribed to our newsletter.<br>
<a href="${UNSUBSCRIBE_URL_PLACEHOLDER}" style="color:#71717a;">Unsubscribe</a>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const text = `${markdownToPlainText(input.content)}\n\n--\nYou are receiving this email because you subscribed to our newsletter.\nUnsubscribe: ${UNSUBSCRIBE_URL_PLACEHOLDER}\n`;

  return { html, text };
}

export function withUnsubscribeUrl(
  rendered: RenderedCampaign,
  unsubscribeUrl: string,
): RenderedCampaign {
  return {
    html: rendered.html
      .split(UNSUBSCRIBE_URL_PLACEHOLDER)
      .join(escapeHtml(unsubscribeUrl)),
    text: rendered.text.split(UNSUBSCRIBE_URL_PLACEHOLDER).join(unsubscribeUrl),
  };
}

// Double opt-in email. Deliberately has no unsubscribe link: the recipient has
// not subscribed yet, and ignoring the mail is the way to decline.
export function renderConfirmation(confirmUrl: string): RenderedCampaign {
  const href = escapeHtml(confirmUrl);
  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Confirm your subscription</title>
</head>
<body style="margin:0;padding:0;background:#f4f4f5;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f4f5;padding:24px 0;">
<tr><td align="center">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:8px;">
<tr><td style="padding:32px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.6;color:#18181b;">
<h1 style="font-size:20px;margin:0 0 16px;">Confirm your subscription</h1>
<p>Please confirm that you want to receive our newsletter.</p>
<p><a href="${href}" style="display:inline-block;padding:12px 24px;background:#18181b;color:#ffffff;text-decoration:none;border-radius:6px;">Confirm subscription</a></p>
<p style="font-size:13px;color:#71717a;">If you did not sign up, you can ignore this email and you will not be subscribed.</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const text = `Please confirm that you want to receive our newsletter:
${confirmUrl}

If you did not sign up, ignore this email and you will not be subscribed.
`;
  return { html, text };
}
