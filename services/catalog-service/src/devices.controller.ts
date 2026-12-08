import { BadRequestException, Controller, Get, NotFoundException, Param, Query, ServiceUnavailableException } from '@nestjs/common';
import { ApiBadRequestResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiParam, ApiProperty, ApiQuery, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import type { Prisma } from './generated/prisma/client';
import { prisma } from './database';

class SourceResponse {
  @ApiProperty({ type: String }) id!: string;
  @ApiProperty({ type: String, format: 'uri' }) url!: string;
  @ApiProperty({ type: String, format: 'date-time' }) retrievedAt!: Date;
  @ApiProperty({ enum: ['VERIFIED'] }) verificationStatus!: string;
}

class DeviceResponse {
  @ApiProperty({ type: String }) id!: string;
  @ApiProperty({ enum: ['GPU', 'CPU'] }) kind!: string;
  @ApiProperty({ type: String }) slug!: string;
  @ApiProperty({ type: String }) name!: string;
  @ApiProperty({ type: String }) manufacturer!: string;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: Date;
  @ApiProperty({ type: String, format: 'date-time' }) updatedAt!: Date;
  @ApiProperty({ type: [SourceResponse] }) sources!: SourceResponse[];
}

class DeviceListResponse {
  @ApiProperty({ type: [DeviceResponse] }) items!: DeviceResponse[];
  @ApiProperty({ type: 'integer', minimum: 1, maximum: 10000 }) page!: number;
  @ApiProperty({ type: 'integer', minimum: 1, maximum: 100 }) limit!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) total!: number;
}

function parseKind(value: unknown, optional = false): 'GPU' | 'CPU' | undefined {
  if (value === undefined && optional) return undefined;
  if (value !== 'GPU' && value !== 'CPU') throw new BadRequestException('kind must be GPU or CPU');
  return value;
}

function parsePositiveInteger(value: unknown, name: string, fallback: number, max: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^[1-9][0-9]*$/.test(value)) {
    throw new BadRequestException(`${name} must be a positive integer`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > max) throw new BadRequestException(`${name} must be at most ${max}`);
  return parsed;
}

const deviceSelect = {
  id: true,
  kind: true,
  slug: true,
  name: true,
  manufacturer: true,
  createdAt: true,
  updatedAt: true,
  sources: {
    where: { source: { verificationStatus: 'VERIFIED' } },
    select: { source: { select: { id: true, url: true, retrievedAt: true, verificationStatus: true } } },
  },
} as const;

type SelectedDevice = Prisma.DeviceGetPayload<{ select: typeof deviceSelect }>;
function response(device: SelectedDevice) {
  return { ...device, sources: device.sources.map(({ source }) => source) };
}

function database() {
  if (!prisma) throw new ServiceUnavailableException('Database is not configured');
  return prisma;
}

@ApiTags('devices')
@Controller('v1/devices')
export class DevicesController {
  @Get()
  @ApiOperation({ summary: 'List published devices with verified sources' })
  @ApiQuery({ name: 'kind', enum: ['GPU', 'CPU'], required: false })
  @ApiQuery({ name: 'page', required: false, schema: { type: 'integer', minimum: 1, maximum: 10000, default: 1 }, description: 'Decimal integer without leading zeros' })
  @ApiQuery({ name: 'limit', required: false, schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 }, description: 'Decimal integer without leading zeros' })
  @ApiOkResponse({ type: DeviceListResponse })
  @ApiBadRequestResponse({ description: 'Invalid query parameters' })
  @ApiServiceUnavailableResponse({ description: 'Database is not configured' })
  async list(@Query('kind') kindParam: unknown, @Query('page') pageParam: unknown, @Query('limit') limitParam: unknown) {
    const kind = parseKind(kindParam, true);
    const page = parsePositiveInteger(pageParam, 'page', 1, 10000);
    const limit = parsePositiveInteger(limitParam, 'limit', 20, 100);
    const db = database();
    const where: Prisma.DeviceWhereInput = {
      status: 'PUBLISHED',
      sources: { some: { source: { verificationStatus: 'VERIFIED' } } },
      ...(kind ? { kind } : {}),
    };
    const [devices, total] = await Promise.all([
      db.device.findMany({ where, select: deviceSelect, orderBy: [{ name: 'asc' }, { id: 'asc' }], skip: (page - 1) * limit, take: limit }),
      db.device.count({ where }),
    ]);
    return { items: devices.map(response), page, limit, total };
  }

  @Get(':kind/:slug')
  @ApiOperation({ summary: 'Get a published device with verified sources' })
  @ApiParam({ name: 'kind', enum: ['GPU', 'CPU'] })
  @ApiParam({ name: 'slug', description: 'Lowercase ASCII letters, digits and hyphens; at most 160 characters' })
  @ApiOkResponse({ type: DeviceResponse })
  @ApiBadRequestResponse({ description: 'Invalid kind or slug' })
  @ApiNotFoundResponse({ description: 'Device not found' })
  @ApiServiceUnavailableResponse({ description: 'Database is not configured' })
  async detail(@Param('kind') kindParam: unknown, @Param('slug') slug: unknown) {
    const kind = parseKind(kindParam);
    if (typeof slug !== 'string' || slug.length > 160 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      throw new BadRequestException('slug must contain lowercase letters, digits and hyphens');
    }
    const device = await database().device.findFirst({
      where: { kind, slug, status: 'PUBLISHED', sources: { some: { source: { verificationStatus: 'VERIFIED' } } } },
      select: deviceSelect,
    });
    if (!device) throw new NotFoundException('Device not found');
    return response(device);
  }
}
