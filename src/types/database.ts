export type UserRole = 'customer' | 'admin';
export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded';
export type DbOrderStatus =
  | 'pending'
  | 'confirmed'
  | 'processing'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          first_name: string;
          last_name: string;
          phone: string | null;
          avatar_url: string | null;
          role: UserRole;
          is_active?: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          first_name?: string;
          last_name?: string;
          phone?: string | null;
          avatar_url?: string | null;
          role?: UserRole;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          first_name?: string;
          last_name?: string;
          phone?: string | null;
          avatar_url?: string | null;
          is_active?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      categories: {
        Row: {
          id: string;
          name: string;
          slug: string;
          description: string;
          image_url: string | null;
          is_active?: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          slug: string;
          description?: string;
          image_url?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          slug?: string;
          description?: string;
          image_url?: string | null;
          is_active?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      products: {
        Row: {
          id: string;
          category_id: string;
          name: string;
          slug: string;
          description: string;
          price: number;
          compare_at_price: number | null;
          stock_quantity: number;
          sku: string;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          category_id: string;
          name: string;
          slug: string;
          description?: string;
          price: number;
          compare_at_price?: number | null;
          stock_quantity?: number;
          sku: string;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          category_id?: string;
          name?: string;
          slug?: string;
          description?: string;
          price?: number;
          compare_at_price?: number | null;
          stock_quantity?: number;
          sku?: string;
          is_active?: boolean;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'products_category_id_fkey';
            columns: ['category_id'];
            referencedRelation: 'categories';
            referencedColumns: ['id'];
          },
        ];
      };
      product_images: {
        Row: {
          id: string;
          product_id: string;
          image_url: string;
          alt_text: string;
          display_order: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          product_id: string;
          image_url: string;
          alt_text?: string;
          display_order?: number;
          created_at?: string;
        };
        Update: {
          image_url?: string;
          alt_text?: string;
          display_order?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'product_images_product_id_fkey';
            columns: ['product_id'];
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
        ];
      };
      carts: {
        Row: {
          id: string;
          user_id: string | null;
          session_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string | null;
          session_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string | null;
          session_id?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      cart_items: {
        Row: {
          id: string;
          cart_id: string;
          product_id: string;
          quantity: number;
          price_at_addition: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          cart_id: string;
          product_id: string;
          quantity: number;
          price_at_addition?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          quantity?: number;
          price_at_addition?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'cart_items_cart_id_fkey';
            columns: ['cart_id'];
            referencedRelation: 'carts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'cart_items_product_id_fkey';
            columns: ['product_id'];
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
        ];
      };
      orders: {
        Row: {
          id: string;
          order_number: string;
          user_id: string | null;
          email: string;
          phone: string;
          shipping_name: string;
          shipping_address: string;
          shipping_city: string;
          shipping_state: string;
          shipping_postal_code: string;
          shipping_country: string;
          subtotal: number;
          delivery_fee: number;
          total_amount: number;
          payment_status: PaymentStatus;
          order_status: DbOrderStatus;
          payment_method: string;
          idempotency_key: string | null;
          guest_token_hash: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          order_number?: string;
          user_id?: string | null;
          email: string;
          phone: string;
          shipping_name: string;
          shipping_address: string;
          shipping_city: string;
          shipping_state: string;
          shipping_postal_code: string;
          shipping_country?: string;
          subtotal: number;
          delivery_fee?: number;
          total_amount: number;
          payment_status?: PaymentStatus;
          order_status?: DbOrderStatus;
          payment_method?: string;
          idempotency_key?: string | null;
          guest_token_hash?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          payment_status?: PaymentStatus;
          order_status?: DbOrderStatus;
          updated_at?: string;
        };
        Relationships: [];
      };
      order_items: {
        Row: {
          id: string;
          order_id: string;
          product_id: string;
          product_name: string;
          quantity: number;
          unit_price: number;
          subtotal: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          order_id: string;
          product_id: string;
          product_name: string;
          quantity: number;
          unit_price: number;
          subtotal: number;
          created_at?: string;
        };
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'order_items_order_id_fkey';
            columns: ['order_id'];
            referencedRelation: 'orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'order_items_product_id_fkey';
            columns: ['product_id'];
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
        ];
      };
      reviews: {
        Row: {
          id: string;
          product_id: string;
          user_id: string;
          order_id: string | null;
          rating: number;
          comment: string;
          is_hidden?: boolean;
          moderated_at?: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          product_id: string;
          user_id: string;
          order_id?: string | null;
          rating: number;
          comment: string;
          is_hidden?: boolean;
          moderated_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          rating?: number;
          comment?: string;
          is_hidden?: boolean;
          moderated_at?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'reviews_product_id_fkey';
            columns: ['product_id'];
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'reviews_order_id_fkey';
            columns: ['order_id'];
            referencedRelation: 'orders';
            referencedColumns: ['id'];
          },
        ];
      };
      contact_messages: {
        Row: {
          id: string;
          user_id: string | null;
          name: string;
          email: string;
          subject: string;
          message: string;
          status: 'new' | 'reviewed' | 'resolved';
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string | null;
          name: string;
          email: string;
          subject: string;
          message: string;
          status?: 'new' | 'reviewed' | 'resolved';
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: 'new' | 'reviewed' | 'resolved';
          updated_at?: string;
        };
        Relationships: [];
      };
      payment_transactions: {
        Row: {
          id: string;
          order_id: string;
          provider: 'paystack' | 'sandbox';
          reference: string;
          idempotency_key: string | null;
          expected_amount: number;
          currency: string;
          status: 'pending' | 'paid' | 'failed' | 'cancelled' | 'refunded';
          provider_session_id: string | null;
          provider_payment_intent_id: string | null;
          failure_reason: string | null;
          verified_at: string | null;
          raw_metadata: Record<string, unknown>;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          order_id: string;
          provider: 'paystack' | 'sandbox';
          reference: string;
          idempotency_key?: string | null;
          expected_amount: number;
          currency?: string;
          status?: 'pending' | 'paid' | 'failed' | 'cancelled' | 'refunded';
          provider_session_id?: string | null;
          provider_payment_intent_id?: string | null;
          failure_reason?: string | null;
          verified_at?: string | null;
          raw_metadata?: Record<string, unknown>;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: 'pending' | 'paid' | 'failed' | 'cancelled' | 'refunded';
          provider_session_id?: string | null;
          provider_payment_intent_id?: string | null;
          failure_reason?: string | null;
          verified_at?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'payment_transactions_order_id_fkey';
            columns: ['order_id'];
            referencedRelation: 'orders';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Views: {
      public_product_reviews: {
        Row: {
          id: string;
          product_id: string;
          rating: number;
          comment: string;
          created_at: string;
          updated_at: string;
          reviewer_name: string;
          verified_purchase: boolean;
        };
        Relationships: [
          {
            foreignKeyName: 'reviews_product_id_fkey';
            columns: ['product_id'];
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Functions: {
      is_admin: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      create_secure_order: {
        Args: {
          p_items: Array<{ product_id: string; quantity: number }>;
          p_email: string;
          p_phone: string;
          p_shipping_name: string;
          p_shipping_address: string;
          p_shipping_city: string;
          p_shipping_state: string;
          p_shipping_postal_code: string;
          p_shipping_country?: string;
          p_payment_method?: string;
          p_idempotency_key?: string | null;
        };
        Returns: Record<string, unknown>;
      };
      get_guest_order_receipt: {
        Args: {
          p_order_id: string;
          p_guest_token: string;
        };
        Returns: Record<string, unknown> | null;
      };
      check_review_eligibility: {
        Args: {
          p_product_id: string;
        };
        Returns: Record<string, unknown>;
      };
      apply_verified_payment_result: {
        Args: {
          p_order_id: string;
          p_reference: string;
          p_provider: string;
          p_verified_status: string;
          p_verified_amount: number;
          p_verified_currency: string;
          p_provider_session_id?: string | null;
          p_provider_payment_intent_id?: string | null;
          p_failure_reason?: string | null;
        };
        Returns: Record<string, unknown>;
      };
      promote_user_to_admin: {
        Args: {
          p_email: string;
        };
        Returns: Record<string, unknown>;
      };
    };
    Enums: Record<string, never>;
  };
}
