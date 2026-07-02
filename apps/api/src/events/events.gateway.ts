import { SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';

// ponytail: minimal gateway proving Socket.IO support is wired end-to-end. Real domain
// events (notifications, live attendance, seat counts) get their own gateways in later phases.
// SECURITY: no `cors: true` (that reflects any origin) and no auth yet — WS auth + an origin
// allowlist MUST land before any real/sensitive event flows through a gateway.
@WebSocketGateway()
export class EventsGateway {
  @SubscribeMessage('ping')
  handlePing(): string {
    return 'pong';
  }
}
