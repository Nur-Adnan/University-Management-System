import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Person, PersonSchema } from './schemas/person.schema';
import { PersonRepository } from './person.repository';
import { PersonService } from './person.service';
import { PersonController } from './person.controller';

@Module({
  imports: [MongooseModule.forFeature([{ name: Person.name, schema: PersonSchema }])],
  controllers: [PersonController],
  providers: [PersonRepository, PersonService],
  exports: [PersonService],
})
export class PeopleModule {}
