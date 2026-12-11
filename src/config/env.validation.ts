import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Min,
  validateSync,
} from 'class-validator';

// `.env.example` ships these optional keys blank ("SMTP_SECURE="). A blank string
// means "not set", not a value to validate: it would fail IsIn/Min (and implicit
// conversion would turn it into 0), blocking boot. Done here rather than in a
// @Transform because implicit conversion runs before decorators.
const BLANK_MEANS_UNSET = [
  'SMTP_PORT',
  'SMTP_SECURE',
  'MAIL_BATCH_SIZE',
  'TRUST_PROXY',
  'NEWSLETTER_TRACKING',
];

enum NodeEnv {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

class EnvironmentVariables {
  @IsOptional()
  @IsEnum(NodeEnv)
  NODE_ENV?: NodeEnv;

  @IsOptional()
  @IsInt()
  @Min(1)
  PORT?: number;

  @IsString()
  DATABASE_URL: string;

  @IsString()
  JWT_SECRET: string;

  @IsString()
  JWT_EXPIRES_IN: string;

  @IsString()
  REFRESH_TOKEN_EXPIRES_IN: string;

  // AWS / Media — deliberately optional. MediaService reads these lazily (see
  // src/media/media.service.ts), specifically so the app can boot without real
  // AWS credentials; marking these required here would silently reintroduce
  // the whole-app boot crash that was fixed for exactly that reason.
  @IsOptional()
  @IsString()
  AWS_REGION?: string;

  @IsOptional()
  @IsString()
  AWS_ACCESS_KEY_ID?: string;

  @IsOptional()
  @IsString()
  AWS_SECRET_ACCESS_KEY?: string;

  @IsOptional()
  @IsString()
  AWS_S3_BUCKET_NAME?: string;

  @IsOptional()
  @IsString()
  AWS_CLOUDFRONT_DOMAIN?: string;

  @IsOptional()
  @IsString()
  PUBLIC_SITE_URL?: string;

  @IsOptional()
  @IsString()
  CORS_ORIGINS?: string;

  // Newsletter email. All optional, like AWS_*: the app must boot without them
  // (campaigns just can't be sent until SMTP_HOST, MAIL_FROM and
  // PUBLIC_SITE_URL are set).
  @IsOptional()
  @IsString()
  SMTP_HOST?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  SMTP_PORT?: number;

  @IsOptional()
  @IsString()
  SMTP_USER?: string;

  @IsOptional()
  @IsString()
  SMTP_PASS?: string;

  @IsOptional()
  @IsIn(['true', 'false'])
  SMTP_SECURE?: string;

  @IsOptional()
  @IsString()
  MAIL_FROM?: string;

  // Same name the LMS backend uses; accepted in place of MAIL_FROM.
  @IsOptional()
  @IsString()
  SMTP_FROM?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  MAIL_BATCH_SIZE?: number;

  @IsOptional()
  @IsString()
  API_PUBLIC_URL?: string;

  // Opt-in open/click tracking for campaigns (needs API_PUBLIC_URL).
  @IsOptional()
  @IsIn(['true', 'false'])
  NEWSLETTER_TRACKING?: string;

  // Shared secret the email provider's bounce/complaint webhook must send.
  // Unset disables the webhook endpoint.
  @IsOptional()
  @IsString()
  BOUNCE_WEBHOOK_SECRET?: string;

  // Number of reverse-proxy hops in front of the app (1 for a single nginx).
  @IsOptional()
  @IsInt()
  @Min(1)
  TRUST_PROXY?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  THROTTLE_TTL?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  THROTTLE_LIMIT?: number;
}

export function validate(
  config: Record<string, unknown>,
): EnvironmentVariables {
  const cleaned = Object.fromEntries(
    Object.entries(config).filter(
      ([key, value]) =>
        !(
          BLANK_MEANS_UNSET.includes(key) &&
          typeof value === 'string' &&
          value.trim() === ''
        ),
    ),
  );

  const validatedConfig = plainToInstance(EnvironmentVariables, cleaned, {
    enableImplicitConversion: true,
  });

  const errors = validateSync(validatedConfig, {
    skipMissingProperties: false,
  });

  if (errors.length > 0) {
    const messages = errors
      .map((error) => Object.values(error.constraints ?? {}).join(', '))
      .join('; ');
    throw new Error(`Environment validation failed: ${messages}`);
  }

  return validatedConfig;
}
