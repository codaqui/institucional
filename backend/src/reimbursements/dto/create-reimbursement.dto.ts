import {
  IsUUID,
  IsNumber,
  IsString,
  IsUrl,
  IsOptional,
  Min,
  MaxLength,
} from 'class-validator';
import { MaxTwoDecimals } from '../../common/money';
import { IsPixKey } from '../../common/pix-key';

export class CreateReimbursementDto {
  @IsUUID()
  accountId: string;

  @IsNumber()
  @Min(0.01)
  @MaxTwoDecimals()
  amount: number;

  @IsString()
  @MaxLength(500)
  description: string;

  @IsUrl()
  receiptUrl: string;

  /**
   * Chave PIX para a devolução (e-mail, telefone, CPF, CNPJ ou aleatória).
   * Dado sensível: só a fila de revisão a recebe de volta.
   */
  @IsPixKey()
  pixKey: string;

  /** Evento interno ao qual a despesa/reembolso está vinculada. */
  @IsOptional()
  @IsUUID()
  eventId?: string;

  /** Ativação de evento externo ao qual a despesa/reembolso está vinculada. */
  @IsOptional()
  @IsUUID()
  externalActivationId?: string;

  /** Metadados livres do evento (título, data etc.) para exibição. */
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  eventMetadata?: string;
}
