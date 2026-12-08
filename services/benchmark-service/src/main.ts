import 'reflect-metadata';
import { Controller, Get, Injectable, Module, OnApplicationShutdown, ServiceUnavailableException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';

const service = 'benchmark-service';
const url = process.env.DATABASE_URL;
const prisma = url ? new PrismaClient({ adapter: new PrismaPg({
  connectionString: url,
  connectionTimeoutMillis: 3000,
  query_timeout: 3000,
}) }) : undefined;

@Controller()
class HealthController {
  @Get('health') health() { return { status: 'ok', service }; }
  @Get('ready') async ready() {
    try {
      if (!prisma) throw new Error('DATABASE_URL is not configured');
      await prisma.$queryRaw`SELECT 1`;
      return { status: 'ok', service, checks: { postgres: 'ok' } };
    } catch {
      throw new ServiceUnavailableException({ status: 'unavailable', service, checks: { postgres: 'unavailable' } });
    }
  }
}
@Injectable()
class DatabaseLifecycle implements OnApplicationShutdown {
  async onApplicationShutdown() { await prisma?.$disconnect(); }
}
@Module({ controllers: [HealthController], providers: [DatabaseLifecycle] }) class AppModule {}
async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = new DocumentBuilder().setTitle(service).setVersion('0.1').build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT || 3000), '0.0.0.0');
}
void bootstrap();
