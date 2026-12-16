import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsEmail, IsObject } from 'class-validator';
import { type AuthUser, CurrentUser } from './auth.decorators.js';
import { SharesService } from './shares.service.js';
import type { Access } from './sharing.js';

/** Accès par page ; seules les pages et niveaux connus sont gardés (voir cleanAccess). */
class AccessBody {
  @IsObject({ message: 'Accès invalides' })
  access!: Access;
}

class ShareBody extends AccessBody {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail({}, { message: 'Adresse e-mail invalide' })
  guestEmail!: string;
}

/** Partages faits par l'utilisateur connecté (pas par une personne invitée : route non @Shared). */
@Controller('shares')
export class SharesController {
  constructor(private readonly shares: SharesService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.shares.list(user.id);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: ShareBody) {
    return this.shares.create(user, body.guestEmail, body.access);
  }

  @Put(':id')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() body: AccessBody) {
    return this.shares.update(user.id, id, body.access);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.shares.remove(user.id, id);
  }
}

