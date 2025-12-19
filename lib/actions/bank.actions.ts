"use server";

import { CountryCode } from "plaid";

import { plaidClient } from "../plaid";
import { parseStringify } from "../utils";

import { getTransactionsByBankId } from "./transaction.actions";
import { getBanks, getBank } from "./user.actions";


// ======================================================
// Get multiple bank accounts
// ======================================================
export const getAccounts = async ({ userId }: getAccountsProps) => {
  try {
    const banks = await getBanks({ userId });

    const accounts = await Promise.all(
      banks?.map(async (bank: Bank) => {
        let accountsResponse;

        try {
          accountsResponse = await plaidClient.accountsBalanceGet({
            access_token: bank.accessToken,
          });
        } catch (error: any) {
          if (error?.response?.data?.error_code === "ITEM_LOGIN_REQUIRED") {
            console.warn("Bank requires relink, returning fallback balance");

            return {
              id: bank.$id,
              availableBalance: 0,
              currentBalance: 0,
              institutionId: "",
              name: "Relink Required",
              officialName: "",
              mask: "0000",
              type: "depository",
              subtype: "checking",
              appwriteItemId: bank.$id,
              sharaebleId: bank.shareableId,
            };
          }

          throw error;
        }

        const accountData = accountsResponse.data.accounts[0];

        const institutionId = accountsResponse.data.item?.institution_id ?? "";

        const institution = institutionId
          ? await getInstitution({ institutionId })
          : null;

        const account = {
          id: accountData.account_id,
          availableBalance: accountData.balances.available ?? 0,
          currentBalance: accountData.balances.current ?? 0,
          institutionId,
          name: accountData.name,
          officialName: accountData.official_name,
          mask: accountData.mask!,
          type: accountData.type as string,
          subtype: accountData.subtype! as string,
          appwriteItemId: bank.$id,
          sharaebleId: bank.shareableId,
        };

        return account;
      })
    );

    const totalBanks = accounts.length;
    const totalCurrentBalance = accounts.reduce(
      (total, account) => total + account.currentBalance,
      0
    );

    return parseStringify({ data: accounts, totalBanks, totalCurrentBalance });
  } catch (error) {
    console.error("An error occurred while getting the accounts:", error);
  }
};



// ======================================================
// Get one bank account
// ======================================================
export const getAccount = async ({ appwriteItemId }: getAccountProps) => {
  try {
    const bank = await getBank({ documentId: appwriteItemId });

    let accountsResponse;

    try {
      accountsResponse = await plaidClient.accountsBalanceGet({
        access_token: bank.accessToken,
      });
    } catch (error: any) {
      if (error?.response?.data?.error_code === "ITEM_LOGIN_REQUIRED") {
        console.warn("Account requires relink. Returning empty fallback.");

        return parseStringify({
          data: {
            id: bank.$id,
            availableBalance: 0,
            currentBalance: 0,
            institutionId: "",
            name: "Relink Required",
            officialName: "",
            mask: "0000",
            type: "depository",
            subtype: "checking",
            appwriteItemId: bank.$id,
          },
          transactions: [],
        });
      }

      throw error;
    }

    const accountData = accountsResponse.data.accounts[0];

    const transferTransactionsData = await getTransactionsByBankId({
      bankId: bank.$id,
    });

    const transferTransactions = transferTransactionsData.documents.map(
      (transferData: Transaction) => ({
        id: transferData.$id,
        name: transferData.name!,
        amount: transferData.amount!,
        date: transferData.$createdAt,
        paymentChannel: transferData.channel,
        category: transferData.category,
        type: transferData.senderBankId === bank.$id ? "debit" : "credit",
      })
    );

    const institutionId = accountsResponse.data.item?.institution_id ?? "";

    const institution = institutionId
      ? await getInstitution({ institutionId })
      : null;

    const transactions = await getTransactions({
      accessToken: bank.accessToken,
    });

    const account = {
      id: accountData.account_id,
      availableBalance: accountData.balances.available ?? 0,
      currentBalance: accountData.balances.current ?? 0,
      institutionId,
      name: accountData.name,
      officialName: accountData.official_name,
      mask: accountData.mask!,
      type: accountData.type as string,
      subtype: accountData.subtype! as string,
      appwriteItemId: bank.$id,
    };

    const allTransactions = [...(transactions ?? []), ...transferTransactions].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );

    return parseStringify({
      data: account,
      transactions: allTransactions,
    });
  } catch (error) {
    console.error("An error occurred while getting the account:", error);
  }
};



// ======================================================
// Get institution
// ======================================================
export const getInstitution = async ({
  institutionId,
}: getInstitutionProps) => {
  try {
    const institutionResponse = await plaidClient.institutionsGetById({
      institution_id: institutionId,
      country_codes: ["US"] as CountryCode[],
    });

    return parseStringify(institutionResponse.data.institution);
  } catch (error) {
    console.error("An error occurred while getting the institution:", error);
  }
};



// ======================================================
// Get transactions
// ======================================================
export const getTransactions = async ({
  accessToken,
}: getTransactionsProps) => {
  let hasMore = true;
  let cursor: string | undefined = undefined;
  let result: any[] = [];

  try {
    while (hasMore) {
      const response = await plaidClient.transactionsSync({
        access_token: accessToken,
        cursor,
      });

      const data = response.data;

      const mapped = data.added.map((t) => ({
        id: t.transaction_id,
        name: t.name,
        paymentChannel: t.payment_channel,
        type: t.payment_channel,
        accountId: t.account_id,
        amount: t.amount,
        pending: t.pending,
        category: t.category?.[0] ?? "",
        date: t.date,
        image: t.logo_url,
      }));

      result.push(...mapped);
      hasMore = data.has_more;
      cursor = data.next_cursor;
    }

    return result;
  } catch (error: any) {
    if (error?.response?.data?.error_code === "ADDITIONAL_CONSENT_REQUIRED") {
      console.warn("User did not consent to transactions. Returning empty.");
      return [];
    }

    console.error("An error occurred while getting transactions:", error);
    return [];
  }
};
