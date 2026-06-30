import { Controller, Get } from '@nestjs/common';
import type { HealthResponse } from '@ums/shared';

@Controller()
export class AppController {
  private readonly startedAt = Date.now();

  @Get('health')
  getHealth(): HealthResponse {
    return {
      status: 'ok',
      service: 'ums-api',
      uptime: Math.floor((Date.now() - this.startedAt) / 1000),
      timestamp: new Date().toISOString(),
    };
  }
}
