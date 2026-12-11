import { IsString, IsNotEmpty, IsOptional } from 'class-validator';

export class RegisterCustomerDto {
  @IsString()
  @IsNotEmpty()
  firebaseToken: string;

  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  email?: string;

  @IsString()
  @IsOptional()
  gender?: string;

  @IsString()
  @IsOptional()
  address?: string;

  @IsString()
  @IsOptional()
  city?: string;

  @IsString()
  @IsOptional()
  state?: string;

  @IsString()
  @IsOptional()
  country?: string;
}

export class LoginCustomerDto {
  @IsString()
  @IsNotEmpty()
  firebaseToken: string;
}
