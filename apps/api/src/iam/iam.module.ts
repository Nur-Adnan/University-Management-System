import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { User, UserSchema } from './schemas/user.schema';
import { UsersRepository } from './users/users.repository';
import { UsersService } from './users/users.service';
import { UsersController } from './users/users.controller';
import { MeController } from './me.controller';
import { SupabaseTokenService } from './auth/supabase-token.service';

@Module({
  imports: [MongooseModule.forFeature([{ name: User.name, schema: UserSchema }])],
  controllers: [MeController, UsersController],
  providers: [UsersRepository, UsersService, SupabaseTokenService],
  exports: [UsersService, SupabaseTokenService],
})
export class IamModule {}
