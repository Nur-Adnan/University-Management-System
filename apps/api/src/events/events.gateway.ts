import { SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';

// ponytail: minimal gateway proving Socket.IO support is wired end-to-end. Real domain
// events (notifications, live attendance, seat counts) get their own gateways in later phases.
@WebSocketGateway({ cors: true })
export class EventsGateway {
  @SubscribeMessage('ping')
  handlePing(): string {
    return 'pong';
  }
}
