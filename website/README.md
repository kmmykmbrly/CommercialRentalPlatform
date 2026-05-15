# Commercial Rental Platform - Web Application

A modern, responsive web application for managing commercial building rentals, built with React, TypeScript, and Supabase.

## Features

### 🏢 Multi-Role Support
- **Admin**: Full system access and management
- **Property Manager**: Manage buildings, leases, and tenants
- **Tenant**: View leases, invoices, and make payments

### 📊 Dashboard
- Real-time statistics and metrics
- Revenue tracking
- Outstanding balance monitoring
- Overdue invoice alerts
- Recent activity feed

### 🏗️ Building Management
- Property portfolio overview
- Building details and metrics
- CAM (Common Area Maintenance) tracking
- Square footage management

### 📄 Lease Management
- Create and manage lease agreements
- Support for NNN, Gross, and Modified Gross leases
- Rent escalation tracking
- Lease document storage

### 🧾 Invoice Management
- Automated monthly billing
- Pro-rata calculations for partial months
- CAM charge calculations
- Invoice status tracking (Draft, Open, Past Due, Paid)
- PDF generation and download

### 💳 Payment Processing
- Payment history tracking
- Multiple payment methods
- Transaction ledger
- Refund management

### 👥 Tenant Management
- Tenant directory
- Contact information
- Company details
- Lease associations

## Tech Stack

- **Frontend**: React 18 + TypeScript
- **Styling**: Tailwind CSS
- **Routing**: React Router v6
- **Backend**: Supabase (PostgreSQL + Auth + Storage)
- **Icons**: Lucide React
- **Charts**: Recharts
- **Date Handling**: date-fns
- **Build Tool**: Vite

## Getting Started

### Prerequisites

- Node.js 18+ and npm
- Supabase account and project

### Installation

1. **Clone the repository**
   ```bash
   cd website
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Configure environment variables**
   ```bash
   cp .env.example .env
   ```

   Edit `.env` and add your Supabase credentials:
   ```env
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-key-here
   ```

4. **Start development server**
   ```bash
   npm run dev
   ```

   The application will open at `http://localhost:3000`

### Build for Production

```bash
npm run build
```

The production build will be in the `dist` directory.

### Preview Production Build

```bash
npm run preview
```

## Project Structure

```
website/
├── src/
│   ├── components/          # Reusable UI components
│   │   ├── Layout.tsx       # Main layout with navigation
│   │   └── ProtectedRoute.tsx
│   ├── contexts/            # React contexts
│   │   └── AuthContext.tsx  # Authentication state
│   ├── lib/                 # Utilities and configurations
│   │   └── supabase.ts      # Supabase client and types
│   ├── pages/               # Page components
│   │   ├── Login.tsx
│   │   ├── Dashboard.tsx
│   │   ├── Buildings.tsx
│   │   ├── Leases.tsx
│   │   ├── Invoices.tsx
│   │   ├── Payments.tsx
│   │   ├── Tenants.tsx
│   │   └── Profile.tsx
│   ├── App.tsx              # Main app component
│   ├── main.tsx             # Entry point
│   └── index.css            # Global styles
├── public/                  # Static assets
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
└── tailwind.config.js
```

## Authentication

The application uses Supabase Auth with email/password authentication.

### Demo Credentials

For testing purposes, you can use these demo accounts:

- **Admin**
  - Email: `admin@example.com`
  - Password: `admin123`

- **Property Manager**
  - Email: `manager@example.com`
  - Password: `manager123`

- **Tenant**
  - Email: `tenant@example.com`
  - Password: `tenant123`

> **Note**: These are demo credentials. In production, create real user accounts through Supabase Auth.

## Row Level Security (RLS)

The application leverages Supabase's Row Level Security to ensure data isolation:

- **Tenants** can only see their own leases, invoices, and payments
- **Property Managers** can see data for buildings they manage
- **Admins** have full access to all data

RLS policies are enforced at the database level, making the application secure by default.

## Features by Role

### Admin
- ✅ View all buildings, leases, invoices, and payments
- ✅ Manage property managers and tenants
- ✅ Access system-wide analytics
- ✅ Override and adjust invoices

### Property Manager
- ✅ Manage assigned buildings
- ✅ Create and manage leases
- ✅ View invoices for their buildings
- ✅ Track payments and outstanding balances
- ✅ Manage tenants in their buildings

### Tenant
- ✅ View their leases
- ✅ View and pay invoices
- ✅ Track payment history
- ✅ Update profile information
- ✅ Download lease documents

## Responsive Design

The application is fully responsive and works seamlessly on:
- 📱 Mobile devices (320px+)
- 📱 Tablets (768px+)
- 💻 Desktops (1024px+)
- 🖥️ Large screens (1280px+)

## Browser Support

- Chrome (latest)
- Firefox (latest)
- Safari (latest)
- Edge (latest)

## Development

### Code Style

The project uses TypeScript with strict mode enabled. Follow these guidelines:

- Use functional components with hooks
- Prefer TypeScript interfaces over types
- Use meaningful variable and function names
- Add comments for complex logic
- Keep components small and focused

### Adding New Features

1. Create new page components in `src/pages/`
2. Add routes in `src/App.tsx`
3. Update navigation in `src/components/Layout.tsx`
4. Add database types in `src/lib/supabase.ts`

### Styling

The project uses Tailwind CSS with custom utility classes defined in `src/index.css`:

- `.btn-primary` - Primary button style
- `.btn-secondary` - Secondary button style
- `.card` - Card container
- `.input` - Form input
- `.label` - Form label
- `.badge` - Status badge
- `.badge-success`, `.badge-warning`, `.badge-danger`, `.badge-info` - Badge variants

## Deployment

### Vercel (Recommended)

1. Push your code to GitHub
2. Import project in Vercel
3. Add environment variables
4. Deploy

### Netlify

1. Build the project: `npm run build`
2. Deploy the `dist` folder to Netlify
3. Add environment variables in Netlify dashboard

### Custom Server

1. Build the project: `npm run build`
2. Serve the `dist` folder with any static file server
3. Ensure environment variables are set

## Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `VITE_SUPABASE_URL` | Your Supabase project URL | Yes |
| `VITE_SUPABASE_ANON_KEY` | Your Supabase anonymous key | Yes |

## Troubleshooting

### "Missing Supabase environment variables"

Make sure you've created a `.env` file with the correct Supabase credentials.

### Authentication not working

1. Check that your Supabase project is active
2. Verify the anon key is correct
3. Ensure RLS policies are properly set up

### Data not loading

1. Check browser console for errors
2. Verify RLS policies allow access
3. Ensure the user is authenticated

## Security

- All API calls use Supabase's built-in authentication
- Row Level Security enforces data access control
- Passwords are never stored in the frontend
- JWT tokens are automatically managed by Supabase
- HTTPS is enforced in production

## Performance

- Code splitting with React Router
- Lazy loading of components
- Optimized bundle size with Vite
- Efficient re-renders with React hooks
- Database queries optimized with proper indexes

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Test thoroughly
5. Submit a pull request

## License

This project is proprietary and confidential.

## Support

For support, please contact your system administrator or open an issue in the repository.

---

Built with ❤️ using React, TypeScript, and Supabase
