import { InlineKeyboard } from 'grammy';

export function confirmKeyboard() {
  return new InlineKeyboard().text('Confirm', 'buy_confirm').text('Cancel', 'buy_cancel');
}
