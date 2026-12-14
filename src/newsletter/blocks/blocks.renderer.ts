import {
  escapeHtml,
  markdownToPlainText,
  markdownToSafeHtml,
  UNSUBSCRIBE_URL_PLACEHOLDER,
  type RenderedCampaign,
} from '../campaign-template.util';
import {
  Block,
  CardBlock,
  ColumnsBlock,
  FooterBlock,
  HeaderBlock,
  LayoutSettings,
  StatsBlock,
} from './block.types';

// Stands in for the accent colour until the whole document is assembled, so the
// block functions don't each need the settings. Control characters are rejected
// by the validator, so this can't collide with anything an editor types.
const ACCENT = '\u0001ACCENT\u0001';
const FONT = 'font-family:Arial, Helvetica, sans-serif;';
const MUTED = '#5b6472';
const INK = '#0A1930';
const BORDER = '#e4e8ee';

const e = escapeHtml;

function link(url: string | undefined, inner: string, style = ''): string {
  return url
    ? `<a href="${e(url)}" target="_blank" style="${style}">${inner}</a>`
    : inner;
}

function img(
  url: string | undefined,
  alt: string | undefined,
  width: number,
  extra = '',
): string {
  if (!url) return '';
  return `<img src="${e(url)}" alt="${e(alt ?? '')}" width="${width}" style="display:block;width:${width}px;max-width:100%;height:auto;border:0;${extra}">`;
}

function row(inner: string, padding: string): string {
  return `<tr><td class="pad-mobile" style="padding:${padding};">${inner}</td></tr>\n`;
}

function bgStyle(color: string, imageUrl?: string): string {
  return `background-color:${color};${
    imageUrl
      ? `background-image:url('${e(imageUrl)}');background-repeat:repeat;`
      : ''
  }`;
}

function header(b: HeaderBlock): string {
  const logo = img(b.logoUrl, b.logoAlt, b.logoWidth);
  const site = b.linkText
    ? link(b.linkUrl, e(b.linkText), 'color:inherit;text-decoration:underline;')
    : '';
  return row(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td valign="middle" align="left">${link(b.linkUrl, logo)}</td>
<td valign="middle" align="right" style="${FONT}font-size:13px;color:${ACCENT};">${site}</td>
</tr></table>`,
    '28px 32px 20px 32px',
  );
}

function heading(b: Block & { type: 'heading' }): string {
  const more = b.linkText
    ? link(
        b.linkUrl,
        `${e(b.linkText)} &rarr;`,
        `${FONT}font-size:13px;font-weight:bold;color:${ACCENT};text-decoration:none;`,
      )
    : '';
  return row(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td align="left"><p style="margin:0;${FONT}font-size:20px;font-weight:bold;color:${INK};">${e(b.title)}</p></td>
<td align="right">${more}</td>
</tr></table>`,
    '24px 32px 16px 32px',
  );
}

function card(b: CardBlock): string {
  const bg = b.variant === 'white' ? '#ffffff' : '#F7F9FB';
  const top = b.imagePosition === 'top';

  const image = b.imageUrl
    ? `<div style="margin-bottom:10px;">${link(b.imageLinkUrl, img(b.imageUrl, b.imageAlt, b.imageWidth))}</div>`
    : '';
  const title = b.title
    ? `<p style="margin:0 0 ${top ? 8 : 14}px 0;${FONT}font-size:15px;font-weight:bold;line-height:19px;color:${INK};">${e(b.title)}</p>`
    : '';
  const more = b.linkText
    ? link(
        b.linkUrl,
        `${e(b.linkText)} &rarr;`,
        `${FONT}font-size:13px;font-weight:bold;color:${ACCENT};text-decoration:none;white-space:nowrap;`,
      )
    : '';
  const badge = b.badgeImageUrl
    ? `<div style="margin-top:12px;">${link(b.badgeLinkUrl, img(b.badgeImageUrl, b.badgeImageAlt, 100))}</div>`
    : '';
  const description = b.description
    ? `<p style="margin:0 0 12px 0;${FONT}font-size:13px;line-height:20px;color:${MUTED};">${e(b.description)}</p>`
    : '';
  const tagList = b.tags
    .map(
      (tag) =>
        `<span style="color:${ACCENT};font-weight:bold;font-size:11px;letter-spacing:0.2px;">${e(tag.toUpperCase())}</span>`,
    )
    .join(' <span style="color:#c7cdd6;">|</span> ');
  const tags = tagList
    ? `<p style="margin:0;${FONT}font-size:11px;line-height:20px;">${tagList}</p>`
    : '';

  const outer = `background-color:${bg};border:1px solid ${BORDER};border-radius:10px;`;

  // Image on top: everything stacks in one column (good for a small picture
  // above the text, or a card narrower than a left/right split can handle).
  if (top) {
    const stacked = [
      image,
      title,
      description,
      tags,
      more ? `<div style="margin-top:12px;">${more}</div>` : '',
      badge,
    ]
      .filter(Boolean)
      .join('');
    return row(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="${outer}"><tr><td valign="top" style="padding:20px;">${stacked}</td></tr></table>`,
      '0 32px 14px 32px',
    );
  }

  const left = [image, title, more, badge].filter(Boolean);
  const right = [description, tags].filter(Boolean);

  const leftCell = left.length
    ? `<td width="150" valign="top" style="padding:20px 10px 20px 20px;">${left.join('')}</td>`
    : '';
  const rightCell = `<td valign="top" style="padding:20px 20px 20px ${left.length ? '10px' : '20px'};${left.length ? `border-left:1px solid ${BORDER};` : ''}">${right.join('')}</td>`;

  return row(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="${outer}"><tr>${leftCell}${rightCell}</tr></table>`,
    '0 32px 14px 32px',
  );
}

function stats(b: StatsBlock): string {
  const cell = (
    item: StatsBlock['items'][number],
  ) => `<td width="50%" valign="middle" style="padding:10px 10px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
${item.iconUrl ? `<td valign="middle" style="padding-right:10px;">${img(item.iconUrl, '', 34)}</td>` : ''}
<td valign="middle"><span style="${FONT}font-size:22px;font-weight:bold;color:#ffffff;">${e(item.value)}</span> <span style="${FONT}font-size:13px;color:#c3cad6;">${e(item.label)}</span></td>
</tr></table></td>`;

  const rows: string[] = [];
  for (let i = 0; i < b.items.length; i += 2) {
    const pair = b.items.slice(i, i + 2);
    rows.push(
      `<tr>${pair.map(cell).join('')}${pair.length === 1 ? '<td width="50%"></td>' : ''}</tr>`,
    );
  }

  const parts: string[] = [];
  if (b.title) {
    parts.push(
      `<p style="margin:0 0 6px 0;${FONT}font-size:20px;font-weight:bold;color:#ffffff;">${e(b.title)}</p>`,
    );
  }
  if (b.subtitle) {
    parts.push(
      `<p style="margin:0 0 10px 0;${FONT}font-size:13.5px;color:#c3cad6;">${e(b.subtitle)}</p>`,
    );
  }
  if (rows.length) {
    parts.push(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows.join('')}</table>`,
    );
  }
  if (b.footerHeading || b.footerText) {
    parts.push(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px;"><tr><td style="border-top:1px solid #253450;font-size:1px;line-height:1px;padding-top:14px;">&nbsp;</td></tr></table>`,
    );
    if (b.footerHeading) {
      parts.push(
        `<p style="margin:16px 0 8px 0;${FONT}font-size:13px;font-weight:bold;letter-spacing:0.5px;color:#ffffff;">${e(b.footerHeading.toUpperCase())}</p>`,
      );
    }
    if (b.footerText) {
      parts.push(
        `<p style="margin:0;${FONT}font-size:13px;color:#c3cad6;">${e(b.footerText)}</p>`,
      );
    }
  }

  return `<tr><td class="pad-mobile" bgcolor="${b.backgroundColor}" style="${bgStyle(b.backgroundColor, b.backgroundImageUrl)}padding:32px 32px 24px 32px;">${parts.join('\n')}</td></tr>\n`;
}

function footer(b: FooterBlock): string {
  const socials = b.socials.length
    ? `<p style="margin:0 0 14px 0;${FONT}font-size:14px;font-weight:bold;color:#ffffff;">${e(b.socialHeading ?? 'Social Handles')}</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${b.socials
        .map(
          (s) =>
            `<td style="padding-right:8px;">${link(s.url, img(s.iconUrl, s.label, 38))}</td>`,
        )
        .join('')}</tr></table>`
    : '';

  const contact: string[] = [];
  if (b.email || b.phones.length) {
    contact.push(
      `<p style="margin:0 0 14px 0;${FONT}font-size:14px;font-weight:bold;color:#ffffff;">${e(b.contactHeading ?? 'Get in Touch:')}</p>`,
    );
  }
  if (b.email) {
    contact.push(
      `<p style="margin:0 0 10px 0;${FONT}font-size:13px;"><a href="mailto:${e(b.email)}" style="color:#e8ecf3;text-decoration:none;">${e(b.email)}</a></p>`,
    );
  }
  for (const phone of b.phones) {
    contact.push(
      `<p style="margin:0 0 6px 0;${FONT}font-size:13px;font-weight:bold;color:#ffffff;">${e(phone)}</p>`,
    );
  }

  const offices = b.offices.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:22px;"><tr><td style="border-top:1px solid #253450;font-size:1px;line-height:1px;padding-top:18px;">&nbsp;</td></tr></table>
<p style="margin:0 0 14px 0;${FONT}font-size:12px;font-weight:bold;letter-spacing:0.5px;color:#9aa6b8;">${e((b.officesHeading ?? 'OFFICES:').toUpperCase())}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${b.offices
        .map(
          (o) =>
            `<tr><td valign="top" style="${FONT}font-size:12.5px;line-height:19px;color:#c3cad6;padding-bottom:10px;"><p style="margin:0 0 4px 0;font-weight:bold;color:#ffffff;">${e(o.name.toUpperCase())}</p><p style="margin:0;">${e(o.address)}</p></td></tr>`,
        )
        .join('')}</table>`
    : '';

  return `<tr><td class="pad-mobile" bgcolor="${b.backgroundColor}" style="${bgStyle(b.backgroundColor, b.backgroundImageUrl)}padding:32px 32px 20px 32px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td valign="top" width="50%">${socials}</td>
<td valign="top" width="50%" align="right">${contact.join('')}</td>
</tr></table>
${offices}
</td></tr>\n`;
}

function columns(b: ColumnsBlock): string {
  if (b.items.length === 0) return '';
  const width = Math.floor(100 / b.items.length);
  const cells = b.items
    .map((item) => {
      const parts: string[] = [];
      if (item.imageUrl) {
        const image = img(item.imageUrl, item.imageAlt, b.imageWidth);
        parts.push(
          `<div style="margin-bottom:10px;${b.align === 'center' ? 'margin-left:auto;margin-right:auto;' : ''}width:${b.imageWidth}px;max-width:100%;">${link(item.imageLinkUrl, image)}</div>`,
        );
      }
      if (item.title) {
        parts.push(
          `<p style="margin:0 0 6px 0;${FONT}font-size:15px;font-weight:bold;line-height:19px;color:${INK};">${e(item.title)}</p>`,
        );
      }
      if (item.text) {
        parts.push(
          `<p style="margin:0 0 8px 0;${FONT}font-size:13px;line-height:20px;color:${MUTED};">${e(item.text)}</p>`,
        );
      }
      if (item.linkText) {
        parts.push(
          link(
            item.linkUrl,
            `${e(item.linkText)} &rarr;`,
            `${FONT}font-size:13px;font-weight:bold;color:${ACCENT};text-decoration:none;`,
          ),
        );
      }
      return `<td class="col" width="${width}%" valign="top" align="${b.align}" style="padding:0 8px 12px 8px;text-align:${b.align};">${parts.join('')}</td>`;
    })
    .join('');

  // The outer padding is 8px less than a normal row so the columns' own side
  // padding lines their content up with the rest of the layout.
  return row(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${cells}</tr></table>`,
    '8px 24px 8px 24px',
  );
}

function renderBlock(b: Block): string {
  switch (b.type) {
    case 'header':
      return header(b);
    case 'text':
      return b.markdown
        ? row(
            `<div style="${FONT}font-size:14.5px;line-height:23px;color:#222222;">${markdownToSafeHtml(b.markdown)}</div>`,
            '0 32px 8px 32px',
          )
        : '';
    case 'heading':
      return heading(b);
    case 'card':
      return card(b);
    case 'stats':
      return stats(b);
    case 'image':
      if (!b.imageUrl && !b.title) return '';
      return row(
        `${b.title ? `<p style="margin:0 0 18px 0;${FONT}font-size:20px;font-weight:bold;color:${INK};text-align:left;">${e(b.title)}</p>` : ''}${b.imageUrl ? `<div align="${b.align}">${link(b.linkUrl, img(b.imageUrl, b.alt, b.maxWidth, b.align === 'center' ? 'margin:0 auto;' : b.align === 'right' ? 'margin:0 0 0 auto;' : ''))}</div>` : ''}`,
        '24px 32px',
      );
    case 'columns':
      return columns(b);
    case 'button': {
      if (!b.text || !b.url) return '';
      const color = b.color ?? ACCENT;
      return `<tr><td class="pad-mobile" align="${b.align}" style="padding:8px 32px 24px 32px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${color}" style="background-color:${color};border-radius:6px;"><a href="${e(b.url)}" target="_blank" style="display:inline-block;padding:12px 26px;${FONT}font-size:14px;font-weight:bold;color:#ffffff;text-decoration:none;">${e(b.text)}</a></td></tr></table></td></tr>\n`;
    }
    case 'divider':
      return row(
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:1px solid ${BORDER};font-size:1px;line-height:1px;">&nbsp;</td></tr></table>`,
        '8px 32px',
      );
    case 'spacer':
      return `<tr><td style="height:${b.height}px;line-height:${b.height}px;font-size:1px;">&nbsp;</td></tr>\n`;
    case 'footer':
      return footer(b);
  }
}

function plainTextOf(b: Block): string {
  switch (b.type) {
    case 'header':
      return [b.linkText, b.linkUrl].filter(Boolean).join(': ');
    case 'text':
      return markdownToPlainText(b.markdown);
    case 'heading':
      return [
        b.title.toUpperCase(),
        b.linkUrl && `${b.linkText ?? 'More'}: ${b.linkUrl}`,
      ]
        .filter(Boolean)
        .join('\n');
    case 'card':
      return [
        b.title,
        b.description,
        b.tags.length ? b.tags.join(' | ') : undefined,
        b.linkUrl && `${b.linkText ?? 'Learn more'}: ${b.linkUrl}`,
      ]
        .filter(Boolean)
        .join('\n');
    case 'stats':
      return [
        b.title,
        b.subtitle,
        ...b.items.map((i) => `${i.value} ${i.label}`),
        b.footerHeading,
        b.footerText,
      ]
        .filter(Boolean)
        .join('\n');
    case 'image':
      return [b.title, b.alt, b.linkUrl].filter(Boolean).join('\n');
    case 'columns':
      return b.items
        .map((item) =>
          [
            item.title,
            item.text,
            item.linkUrl && `${item.linkText ?? 'Learn more'}: ${item.linkUrl}`,
          ]
            .filter(Boolean)
            .join('\n'),
        )
        .filter((part) => part !== '')
        .join('\n\n');
    case 'button':
      return b.text && b.url ? `${b.text}: ${b.url}` : '';
    case 'divider':
      return '----';
    case 'spacer':
      return '';
    case 'footer':
      return [
        b.email && `Email: ${b.email}`,
        ...b.phones,
        ...b.offices.map((o) => `${o.name}: ${o.address}`),
      ]
        .filter(Boolean)
        .join('\n');
  }
}

export function renderBlocks(input: {
  subject: string;
  preheader?: string | null;
  blocks: Block[];
  settings: LayoutSettings;
}): RenderedCampaign {
  const { accentColor, backgroundColor } = input.settings;
  const preheader = input.preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;opacity:0;">${e(input.preheader)}</div>`
    : '';

  const body = input.blocks.map(renderBlock).join('');

  // Always last, whatever the layout contains: every mail must carry a working
  // unsubscribe link, so it is not a block an editor can forget or delete.
  const compliance = `<tr><td class="pad-mobile" style="padding:16px 32px 28px;${FONT}font-size:12px;line-height:1.5;color:#71717a;border-top:1px solid ${BORDER};">
You are receiving this email because you subscribed to our newsletter.<br>
<a href="${UNSUBSCRIBE_URL_PLACEHOLDER}" style="color:#71717a;">Unsubscribe</a>
</td></tr>\n`;

  const html = `<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<title>${e(input.subject)}</title>
<style>
  body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
  table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
  img { -ms-interpolation-mode: bicubic; border: 0; line-height: 100%; outline: none; text-decoration: none; }
  body { margin: 0; padding: 0; width: 100% !important; }
  p { margin: 0 0 16px 0; }
  a { color: ${accentColor}; }
  @media only screen and (max-width: 620px) {
    .email-container { width: 100% !important; }
    .pad-mobile { padding-left: 16px !important; padding-right: 16px !important; }
    .col { display: block !important; width: 100% !important; padding: 0 0 16px 0 !important; text-align: center !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:${backgroundColor};">
${preheader}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${backgroundColor};">
<tr><td align="center" style="padding:0;">
<table role="presentation" class="email-container" align="center" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;margin:0 auto;background-color:#ffffff;">
${body}${compliance}</table>
</td></tr>
</table>
</body>
</html>`;

  const text = `${input.blocks
    .map(plainTextOf)
    .filter((part) => part.trim() !== '')
    .join(
      '\n\n',
    )}\n\n--\nYou are receiving this email because you subscribed to our newsletter.\nUnsubscribe: ${UNSUBSCRIBE_URL_PLACEHOLDER}\n`;

  return {
    html: html.split(ACCENT).join(accentColor),
    text,
  };
}
