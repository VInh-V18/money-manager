/** Bam va so khop mat khau / ma du phong 2FA bang bcrypt (khong bao gio luu ban ro). */

import bcrypt from "bcrypt";

const SALT_ROUNDS = 10;  // do kho bcrypt: 2^10 vong (~70ms/lan), du cham de chong do vet can

// Bam mat khau truoc khi luu DB (moi lan bam ra chuoi khac nhau nho salt ngau nhien)
export const hashPassword = async (plain) => bcrypt.hash(plain, SALT_ROUNDS);

// So mat khau nguoi dung nhap voi ban bam trong DB -> true/false
export const comparePassword = async (plain, hashed) =>
  bcrypt.compare(plain, hashed);
