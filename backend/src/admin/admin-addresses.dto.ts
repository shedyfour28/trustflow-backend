import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class AdminAddressActionDto {
  @ApiProperty({ description: 'Stellar public key (G...) to act on' })
  @IsString()
  @IsNotEmpty()
  address!: string;
}
