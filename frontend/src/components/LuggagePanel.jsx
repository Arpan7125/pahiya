import React, { useState } from 'react';

const LuggagePanel = ({ selectLuggage, setLuggagePanel }) => {
    const [luggageType, setLuggageType] = useState('');
    const [dimensions, setDimensions] = useState({ length: '', width: '', height: '' });

    const handleLuggageSelect = (type) => {
        setLuggageType(type);
        if (type !== 'premium') {
            setDimensions({ length: '', width: '', height: '' });
        }
    };

    const handleSubmit = () => {
        selectLuggage({ type: luggageType, dimensions });
        setLuggagePanel(false);
    };

    return (
        <div className='p-4'>
            <h4 className='text-xl font-semibold mb-4'>Select Luggage Type</h4>
            <div className='flex flex-col space-y-2'>
                {['small', 'medium', 'large', 'premium'].map((type) => (
                    <button
                        key={type}
                        className={`p-2 border ${luggageType === type ? 'border-black' : 'border-gray-300'}`}
                        onClick={() => handleLuggageSelect(type)}
                    >
                        {type.charAt(0).toUpperCase() + type.slice(1)}
                    </button>
                ))}
            </div>
            {luggageType === 'premium' && (
                <div className='mt-4'>
                    <h5 className='text-lg font-semibold mb-2'>Enter Dimensions (cm)</h5>
                    <input
                        type='number'
                        placeholder='Length'
                        value={dimensions.length}
                        onChange={(e) => setDimensions({ ...dimensions, length: e.target.value })}
                        className='p-2 border border-gray-300 mb-2 w-full'
                    />
                    <input
                        type='number'
                        placeholder='Width'
                        value={dimensions.width}
                        onChange={(e) => setDimensions({ ...dimensions, width: e.target.value })}
                        className='p-2 border border-gray-300 mb-2 w-full'
                    />
                    <input
                        type='number'
                        placeholder='Height'
                        value={dimensions.height}
                        onChange={(e) => setDimensions({ ...dimensions, height: e.target.value })}
                        className='p-2 border border-gray-300 mb-2 w-full'
                    />
                </div>
            )}
            <button onClick={handleSubmit} className='bg-black text-white px-4 py-2 rounded-lg mt-4 w-full'>
                Confirm
            </button>
        </div>
    );
};

export default LuggagePanel;