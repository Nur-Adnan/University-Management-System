import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Term, TermSchema } from './schemas/term.schema';
import { TermRepository } from './term.repository';
import { TermService } from './term.service';
import { TermController } from './term.controller';

@Module({
  imports: [MongooseModule.forFeature([{ name: Term.name, schema: TermSchema }])],
  controllers: [TermController],
  providers: [TermRepository, TermService],
  exports: [TermService],
})
export class CalendarModule {}
